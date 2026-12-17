import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { env, exports } from "cloudflare:workers";
import { beforeEach, expect, it } from "vite-plus/test";

// Send the client's HTTP requests straight to this Worker's fetch handler,
// the same path a remote client takes to the deployed /mcp URL.
function connect(): Promise<Client> {
	const transport = new StreamableHTTPClientTransport(new URL("https://example.com/mcp"), {
		fetch: (input, init) => {
			const request = input instanceof Request ? input : new Request(input, init);
			return exports.default.fetch(request);
		},
	});
	const client = new Client({ name: "step-02-test", version: "1.0.0" });
	return client.connect(transport).then(() => client);
}

function textOf(result: { content?: unknown }): string {
	const blocks = (result.content ?? []) as Array<{ type: string; text?: string }>;
	return blocks
		.filter((block) => block.type === "text")
		.map((block) => block.text ?? "")
		.join("");
}

async function clearNotes(): Promise<void> {
	let cursor: string | undefined;
	do {
		const page = await env.NOTES.list({ prefix: "note:", cursor });
		await Promise.all(page.keys.map((key) => env.NOTES.delete(key.name)));
		cursor = page.list_complete ? undefined : page.cursor;
	} while (cursor !== undefined);
}

beforeEach(clearNotes);

it("lists the notes tools with their annotations", async () => {
	const client = await connect();
	try {
		const { tools } = await client.listTools();
		expect(tools.map((tool) => tool.name).sort()).toEqual([
			"create_note",
			"delete_note",
			"get_note",
			"list_notes",
		]);

		const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));
		expect(toolsByName.get("list_notes")?.annotations?.readOnlyHint).toBe(true);
		expect(toolsByName.get("get_note")?.annotations?.readOnlyHint).toBe(true);
		expect(toolsByName.get("create_note")?.annotations?.readOnlyHint).toBe(false);
		expect(toolsByName.get("delete_note")?.annotations?.readOnlyHint).toBe(false);
		expect(toolsByName.get("delete_note")?.annotations?.destructiveHint).toBe(true);
	} finally {
		await client.close();
	}
});

it("creates, reads, lists and deletes a note through KV", async () => {
	const creator = await connect();
	let id = "";
	try {
		const created = await creator.callTool({
			name: "create_note",
			arguments: {
				title: "Karachi Foods price list",
				body: "Called Ali at Karachi Foods; wants a price list on Friday.",
				category: "sales",
			},
		});
		expect(created.isError).not.toBe(true);

		const note = created.structuredContent as {
			id: string;
			title: string;
			body: string;
			category: string;
			createdAt: string;
		};
		expect(note.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
		expect(note.title).toBe("Karachi Foods price list");
		expect(note.body).toContain("Ali");
		expect(note.category).toBe("sales");
		expect(Number.isNaN(Date.parse(note.createdAt))).toBe(false);
		id = note.id;

		// A separate client and request sees the same note because it is in KV.
		const reader = await connect();
		try {
			const fetched = await reader.callTool({ name: "get_note", arguments: { id } });
			expect(fetched.structuredContent).toEqual(note);
			expect(textOf(fetched)).toContain("Karachi Foods price list");

			const listed = await reader.callTool({ name: "list_notes", arguments: {} });
			const page = listed.structuredContent as {
				notes: Array<Record<string, unknown>>;
				nextCursor: string | null;
			};
			expect(page.nextCursor).toBeNull();
			expect(page.notes).toEqual([
				{
					id: note.id,
					title: note.title,
					category: note.category,
					createdAt: note.createdAt,
				},
			]);
			expect("body" in page.notes[0]).toBe(false);
			expect(textOf(listed)).not.toContain("Called Ali");

			const deleted = await reader.callTool({ name: "delete_note", arguments: { id } });
			expect(deleted.structuredContent).toEqual({
				id,
				title: "Karachi Foods price list",
				deleted: true,
			});

			const missing = await reader.callTool({ name: "get_note", arguments: { id } });
			expect(missing.isError).toBe(true);
			expect(textOf(missing)).toContain("No note found");

			const afterDelete = await reader.callTool({ name: "list_notes", arguments: {} });
			expect(afterDelete.structuredContent).toEqual({ notes: [], nextCursor: null });
		} finally {
			await reader.close();
		}
	} finally {
		await creator.close();
	}
});

it("filters list_notes by category and pages results with a cursor", async () => {
	const client = await connect();
	try {
		await client.callTool({
			name: "create_note",
			arguments: { title: "Customer call", body: "Customer details", category: "customer" },
		});
		await client.callTool({
			name: "create_note",
			arguments: { title: "Friday follow-up", body: "Send price list", category: "follow_up" },
		});
		await client.callTool({
			name: "create_note",
			arguments: { title: "Order pricing", body: "Bulk discount", category: "sales" },
		});

		const filtered = await client.callTool({
			name: "list_notes",
			arguments: { category: "follow_up" },
		});
		const filteredPage = filtered.structuredContent as {
			notes: Array<{ title: string }>;
			nextCursor: string | null;
		};
		expect(filteredPage.notes.map((note) => note.title)).toEqual(["Friday follow-up"]);

		const first = await client.callTool({ name: "list_notes", arguments: { limit: 1 } });
		const firstPage = first.structuredContent as {
			notes: Array<{ id: string }>;
			nextCursor: string | null;
		};
		expect(firstPage.notes).toHaveLength(1);
		expect(typeof firstPage.nextCursor).toBe("string");

		const second = await client.callTool({
			name: "list_notes",
			arguments: { limit: 2, cursor: firstPage.nextCursor },
		});
		const secondPage = second.structuredContent as {
			notes: Array<{ id: string }>;
			nextCursor: string | null;
		};
		expect(secondPage.notes).toHaveLength(2);
		expect(secondPage.nextCursor).toBeNull();

		const ids = [firstPage.notes[0].id, ...secondPage.notes.map((note) => note.id)];
		expect(new Set(ids).size).toBe(3);
	} finally {
		await client.close();
	}
});

it("returns clear errors for missing notes and invalid input", async () => {
	const client = await connect();
	try {
		const id = crypto.randomUUID();

		const missing = await client.callTool({ name: "get_note", arguments: { id } });
		expect(missing.isError).toBe(true);
		expect(textOf(missing)).toContain(`No note found with id "${id}"`);
		expect(textOf(missing)).toContain("Call list_notes");

		const missingDelete = await client.callTool({ name: "delete_note", arguments: { id } });
		expect(missingDelete.isError).toBe(true);
		expect(textOf(missingDelete)).toContain("Nothing was deleted");
		expect(textOf(missingDelete)).toContain("Call list_notes");

		const badId = await client.callTool({
			name: "get_note",
			arguments: { id: "not-a-note-id" },
		});
		expect(badId.isError).toBe(true);
		expect(textOf(badId)).toContain("Use a note ID returned by list_notes or create_note.");

		const badLimit = await client.callTool({ name: "list_notes", arguments: { limit: 0 } });
		expect(badLimit.isError).toBe(true);
		expect(textOf(badLimit)).toContain("Input validation error");

		const badCategory = await client.callTool({
			name: "create_note",
			arguments: { title: "Urgent", body: "Not a real category", category: "urgent" },
		});
		expect(badCategory.isError).toBe(true);
		expect(textOf(badCategory)).toContain("Input validation error");
		expect(textOf(badCategory)).toContain("customer");

		const blankTitle = await client.callTool({
			name: "create_note",
			arguments: { title: "   ", body: "Blank title", category: "general" },
		});
		expect(blankTitle.isError).toBe(true);
		expect(textOf(blankTitle)).toContain("Input validation error");

		const longTitle = await client.callTool({
			name: "create_note",
			arguments: {
				title: "x".repeat(121),
				body: "Too long a title",
				category: "general",
			},
		});
		expect(longTitle.isError).toBe(true);
		expect(textOf(longTitle)).toContain("Input validation error");
	} finally {
		await client.close();
	}
});

it("keeps concurrent note creations separate in KV", async () => {
	const client = await connect();
	try {
		const titles = Array.from({ length: 10 }, (_, i) => `Customer note ${i + 1}`);
		await Promise.all(
			titles.map((title) =>
				client.callTool({
					name: "create_note",
					arguments: { title, body: `Details for ${title}`, category: "customer" },
				}),
			),
		);

		const listed = await client.callTool({ name: "list_notes", arguments: { limit: 50 } });
		const page = listed.structuredContent as { notes: Array<{ title: string }> };
		expect(page.notes.map((note) => note.title).sort()).toEqual([...titles].sort());
	} finally {
		await client.close();
	}
});
