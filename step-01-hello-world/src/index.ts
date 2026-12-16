import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

// Tools are described for the model: a clear name, a description that says
// when to use it, and a tight Zod schema for the inputs and the output.

const GreetInput = z.object({
	name: z.string().min(1).max(100).describe("The name of the person to greet"),
});

const GreetOutput = z.object({
	greeting: z.string().describe("The friendly greeting to show the user"),
});

const GetTimeInput = z.object({
	timezone: z
		.string()
		.min(1)
		.max(64)
		.optional()
		.describe("IANA time zone name, such as Asia/Karachi or America/New_York. Defaults to UTC."),
});

const GetTimeOutput = z.object({
	timezone: z.string().describe("The time zone the time is shown in"),
	time: z.string().describe("The current date and time, written out in words"),
	iso: z.string().describe("The current time in ISO 8601 format (UTC)"),
});

// Called by the handler once per request, so every request gets its own
// McpServer and nothing about one caller can leak into another.
function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-01",
		version: "1.0.0",
	});

	server.registerTool(
		"greet",
		{
			title: "Greet a person",
			description:
				"Return a friendly greeting for a person's name. Use it when the user asks you to greet someone, say hello to them, or welcome them by name.",
			inputSchema: GreetInput,
			outputSchema: GreetOutput,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		({ name }) => {
			const greeting = `Hello, ${name}! Welcome to Stockroom.`;
			return {
				content: [{ type: "text", text: greeting }],
				structuredContent: { greeting },
			};
		},
	);

	server.registerTool(
		"get_time",
		{
			title: "Get the current time",
			description:
				"Return the current date and time in an IANA time zone (for example Asia/Karachi or America/New_York), or in UTC when no time zone is given. Use it when the user asks what time or date it is now, here or somewhere else.",
			inputSchema: GetTimeInput,
			outputSchema: GetTimeOutput,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		({ timezone }) => {
			const zone = timezone ?? "UTC";
			const now = new Date();
			try {
				const time = new Intl.DateTimeFormat("en-US", {
					timeZone: zone,
					dateStyle: "full",
					timeStyle: "long",
				}).format(now);
				return {
					content: [{ type: "text", text: `${time} (${zone})` }],
					structuredContent: { timezone: zone, time, iso: now.toISOString() },
				};
			} catch {
				// A bad time zone is a user mistake, not a server fault: return a
				// recoverable error the model can read and correct.
				return {
					content: [
						{
							type: "text",
							text: `Unknown time zone "${zone}". Use an IANA name such as UTC, Asia/Karachi or America/New_York.`,
						},
					],
					isError: true,
				};
			}
		},
	);

	return server;
}

// One stateless handler for the whole Worker. It holds no request data: the
// factory above builds a fresh server on every call.
const handler = createMcpHandler(createServer, { route: "/mcp" });

export default {
	fetch(request, env, ctx) {
		return handler(request, env, ctx);
	},
} satisfies ExportedHandler;
