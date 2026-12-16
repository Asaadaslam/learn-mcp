import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

// Send the client's HTTP requests straight to this Worker's fetch handler,
// the same path a remote client takes to the deployed /mcp URL.
function connect(): Promise<Client> {
	const transport = new StreamableHTTPClientTransport(new URL("https://example.com/mcp"), {
		fetch: (input, init) => {
			const request = input instanceof Request ? input : new Request(input, init);
			return exports.default.fetch(request);
		},
	});
	const client = new Client({ name: "step-01-test", version: "1.0.0" });
	return client.connect(transport).then(() => client);
}

function textOf(result: { content?: unknown }): string {
	const blocks = (result.content ?? []) as Array<{ type: string; text?: string }>;
	return blocks
		.filter((block) => block.type === "text")
		.map((block) => block.text ?? "")
		.join("");
}

it("lists greet and get_time", async () => {
	const client = await connect();
	try {
		const { tools } = await client.listTools();
		expect(tools.map((tool) => tool.name).sort()).toEqual(["get_time", "greet"]);
	} finally {
		await client.close();
	}
});

it("calls both tools with structured results", async () => {
	const client = await connect();
	try {
		const greeter = await client.callTool({
			name: "greet",
			arguments: { name: "Ayesha" },
		});
		expect(textOf(greeter)).toContain("Ayesha");
		expect(greeter.structuredContent).toEqual({
			greeting: "Hello, Ayesha! Welcome to Stockroom.",
		});

		const clock = await client.callTool({
			name: "get_time",
			arguments: { timezone: "Asia/Karachi" },
		});
		const structured = clock.structuredContent as {
			timezone: string;
			time: string;
			iso: string;
		};
		expect(structured.timezone).toBe("Asia/Karachi");
		expect(structured.time).toMatch(/\d{4}/);
		expect(Number.isNaN(Date.parse(structured.iso))).toBe(false);

		const badZone = await client.callTool({
			name: "get_time",
			arguments: { timezone: "Mars/Olympus" },
		});
		expect(badZone.isError).toBe(true);
		expect(textOf(badZone)).toContain("Unknown time zone");
	} finally {
		await client.close();
	}
});

it("keeps 20 concurrent greet calls separate", async () => {
	const names = Array.from({ length: 20 }, (_, i) => `Customer ${i + 1}`);
	const clients = await Promise.all(names.map(() => connect()));
	try {
		// All 20 calls are in flight at the same time against the same Worker.
		const results = await Promise.all(
			names.map((name, i) => clients[i].callTool({ name: "greet", arguments: { name } })),
		);
		results.forEach((result, i) => {
			const name = names[i];
			expect(textOf(result)).toContain(name);
			expect(result.structuredContent).toEqual({
				greeting: `Hello, ${name}! Welcome to Stockroom.`,
			});
		});
	} finally {
		await Promise.all(clients.map((client) => client.close()));
	}
});
