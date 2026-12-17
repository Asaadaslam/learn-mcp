import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Deliberately badly designed example for BAD-VS-GOOD.md. This tool is NOT
// registered by src/index.ts, so it is not part of the live MCP server.

// Loose input: nothing is required, there are no length limits, category is
// free text instead of an enum, and extra fields are silently accepted.
const SaveDataInput = z
	.object({
		title: z.string().optional(),
		body: z.string().optional(),
		category: z.string().optional(),
	})
	.passthrough();

export function registerBadExample(server: McpServer): void {
	// Vague name, no description, no title, no output schema, no annotations.
	server.registerTool(
		"save_data",
		{
			inputSchema: SaveDataInput,
		},
		async (args) => {
			const note = {
				id: crypto.randomUUID(),
				title: args.title ?? "Untitled",
				body: args.body ?? "",
				category: args.category ?? "general",
				createdAt: new Date().toISOString(),
			};
			await env.NOTES.put(`note:${note.id}`, JSON.stringify(note));
			return {
				content: [{ type: "text" as const, text: "Saved" }],
			};
		},
	);
}
