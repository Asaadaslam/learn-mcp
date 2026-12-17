import { env } from "cloudflare:workers";
import { McpServer, ResourceNotFoundError, ResourceTemplate } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

// Notes live in the NOTES Workers KV namespace, not in a module-level Map.
// A deployed Worker can run as many copies across many locations, and each
// request may reach a different copy, so in-memory notes would vanish or be
// invisible to the next request. Every copy can read the same KV namespace.

const NoteCategory = z.enum(["customer", "sales", "follow_up", "general"]);

const NoteId = z
	.string()
	.regex(
		/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
		"Use a note ID returned by list_notes or create_note.",
	);

const NoteSchema = z.object({
	id: NoteId.describe("The unique ID of the note"),
	title: z.string().describe("The short title of the note"),
	body: z.string().describe("The full text of the note"),
	category: NoteCategory.describe("The kind of note"),
	createdAt: z.iso.datetime().describe("When the note was created, in ISO 8601 format (UTC)"),
});

type Note = z.infer<typeof NoteSchema>;

const NoteSummarySchema = z.object({
	id: NoteId.describe("The unique ID of the note"),
	title: z.string().describe("The short title of the note"),
	category: NoteCategory.describe("The kind of note"),
	createdAt: z.iso.datetime().describe("When the note was created, in ISO 8601 format (UTC)"),
});

const ListNotesInput = z.object({
	category: NoteCategory.optional().describe(
		"Only return notes in this category. Omit it to list notes from every category.",
	),
	limit: z
		.number()
		.int()
		.min(1)
		.max(50)
		.default(20)
		.describe("The maximum number of note summaries to return, from 1 to 50. Defaults to 20."),
	cursor: z
		.string()
		.min(1)
		.max(512)
		.optional()
		.describe(
			"Opaque pagination cursor from the previous list_notes result. Omit it on the first call.",
		),
});

const ListNotesOutput = z.object({
	notes: z.array(NoteSummarySchema).describe("The matching notes, as short summaries"),
	nextCursor: z
		.string()
		.nullable()
		.describe("Pass this cursor to list_notes for the next page, or null when there are no more."),
});

const GetNoteInput = z.object({
	id: NoteId.describe("The ID of the note to read, as returned by list_notes or create_note."),
});

const CreateNoteInput = z.object({
	title: z
		.string()
		.trim()
		.min(1)
		.max(120)
		.describe(
			"Short title for the note, up to 120 characters, for example 'Karachi Foods price list'.",
		),
	body: z
		.string()
		.trim()
		.min(1)
		.max(5000)
		.describe("The full text of the note, up to 5000 characters."),
	category: NoteCategory.describe(
		"The kind of note: customer for customer details, sales for orders and pricing, follow_up for future actions, general for anything else.",
	),
});

const DeleteNoteInput = z.object({
	id: NoteId.describe("The ID of the note to delete, as returned by list_notes."),
});

const DeleteNoteOutput = z.object({
	id: NoteId.describe("The ID of the deleted note"),
	title: z.string().describe("The title of the deleted note"),
	deleted: z.literal(true).describe("True when the note was deleted"),
});

const SummarizeNotesPromptInput = z.object({
	tag: z
		.string()
		.max(40)
		.optional()
		.describe(
			"Optional tag or category to summarize, for example sales or follow_up. Omit it to summarize every saved note.",
		),
});

function noteKey(id: string): string {
	return `note:${id}`;
}

function noteUri(id: string): string {
	return `note://${id}`;
}

type NoteLookup = { status: "found"; note: Note } | { status: "missing" } | { status: "error" };

async function readNote(id: string): Promise<NoteLookup> {
	let raw: string | null;
	try {
		raw = await env.NOTES.get(noteKey(id));
	} catch {
		return { status: "error" };
	}
	if (raw === null) return { status: "missing" };
	try {
		const parsed = NoteSchema.safeParse(JSON.parse(raw));
		return parsed.success ? { status: "found", note: parsed.data } : { status: "missing" };
	} catch {
		return { status: "missing" };
	}
}

async function listAllNotes(): Promise<Note[]> {
	const notes: Note[] = [];
	let cursor: string | undefined;
	do {
		const page = await env.NOTES.list({ prefix: "note:", cursor });
		const lookups = await Promise.all(
			page.keys.map((key) => readNote(key.name.slice("note:".length))),
		);
		if (lookups.some((lookup) => lookup.status === "error")) {
			throw new Error("Could not read the saved notes right now.");
		}
		for (const lookup of lookups) {
			if (lookup.status === "found") notes.push(lookup.note);
		}
		cursor = page.list_complete ? undefined : page.cursor;
	} while (cursor !== undefined);
	return notes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function toolError(message: string) {
	return {
		isError: true as const,
		content: [{ type: "text" as const, text: message }],
	};
}

// Called by the handler once per request, so every request gets its own
// McpServer and nothing about one caller can leak into another.
function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-03",
		version: "1.0.0",
	});

	server.registerTool(
		"list_notes",
		{
			title: "List account notes",
			description:
				"List saved account notes as short summaries, with an optional category filter and pagination. Use it to see which notes exist or to find a note's ID before calling get_note or delete_note. It does not return note bodies; use get_note to read a note's full text.",
			inputSchema: ListNotesInput,
			outputSchema: ListNotesOutput,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ category, limit, cursor }) => {
			let notes: Note[];
			let nextCursor: string | null;
			try {
				const page = await env.NOTES.list({
					prefix: "note:",
					limit,
					cursor,
				});
				const lookups = await Promise.all(
					page.keys.map((key) => readNote(key.name.slice("note:".length))),
				);
				if (lookups.some((lookup) => lookup.status === "error")) {
					return toolError("Could not read the saved notes right now. Try list_notes again.");
				}
				notes = lookups
					.flatMap((lookup) => (lookup.status === "found" ? [lookup.note] : []))
					.filter((note) => category === undefined || note.category === category)
					.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
				nextCursor = page.list_complete ? null : page.cursor;
			} catch {
				return toolError(
					cursor === undefined
						? "Could not list notes right now. Try list_notes again."
						: "That pagination cursor is invalid or has expired. Call list_notes without a cursor to start from the first page.",
				);
			}

			const summaries = notes.map((note) => ({
				id: note.id,
				title: note.title,
				category: note.category,
				createdAt: note.createdAt,
			}));

			const heading =
				summaries.length === 0
					? `No notes found${category ? ` in category "${category}"` : ""}.`
					: `Found ${summaries.length} note${summaries.length === 1 ? "" : "s"}${category ? ` in category "${category}"` : ""}.`;
			const lines = summaries.map(
				(note) => `${note.id} · ${note.title} · ${note.category} · ${note.createdAt}`,
			);
			const text = lines.length > 0 ? `${heading}\n${lines.join("\n")}` : heading;

			return {
				content: [{ type: "text", text }],
				structuredContent: { notes: summaries, nextCursor },
			};
		},
	);

	server.registerTool(
		"get_note",
		{
			title: "Read a note",
			description:
				"Return one saved account note's full title, body, category and creation time by its ID. Use it when the note ID is already known, for example from list_notes or create_note. To browse notes without an ID, use list_notes.",
			inputSchema: GetNoteInput,
			outputSchema: NoteSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ id }) => {
			const lookup = await readNote(id);
			if (lookup.status === "missing") {
				return toolError(`No note found with id "${id}". Call list_notes to find a valid note ID.`);
			}
			if (lookup.status === "error") {
				return toolError(`Could not read note "${id}" right now. Try get_note again.`);
			}
			const note = lookup.note;

			return {
				content: [
					{
						type: "text",
						text: `Note "${note.title}" (${note.category}), created ${note.createdAt}:\n\n${note.body}`,
					},
				],
				structuredContent: note,
			};
		},
	);

	server.registerTool(
		"create_note",
		{
			title: "Create a note",
			description:
				"Save a new account note about a customer, sales conversation or follow-up task. Use it when the user asks to add, record or save a note. It creates a new note and returns its ID; it does not edit existing notes.",
			inputSchema: CreateNoteInput,
			outputSchema: NoteSchema,
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async ({ title, body, category }) => {
			const note: Note = {
				id: crypto.randomUUID(),
				title,
				body,
				category,
				createdAt: new Date().toISOString(),
			};

			try {
				await env.NOTES.put(noteKey(note.id), JSON.stringify(note));
			} catch {
				return toolError("Could not save the note right now. Try create_note again.");
			}

			handler.notify.resourcesChanged();

			return {
				content: [{ type: "text", text: `Created note "${note.title}" (${note.id}).` }],
				structuredContent: note,
			};
		},
	);

	server.registerTool(
		"delete_note",
		{
			title: "Delete a note",
			description:
				"Permanently delete one saved account note by its ID. Use it when the user asks to remove or delete a specific note. This cannot be undone. Use list_notes to find a note's ID.",
			inputSchema: DeleteNoteInput,
			outputSchema: DeleteNoteOutput,
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ id }) => {
			const lookup = await readNote(id);
			if (lookup.status === "missing") {
				return toolError(
					`No note found with id "${id}". Nothing was deleted. Call list_notes to find a valid note ID.`,
				);
			}
			if (lookup.status === "error") {
				return toolError(
					`Could not read note "${id}" right now, so nothing was deleted. Try delete_note again.`,
				);
			}
			const note = lookup.note;

			try {
				await env.NOTES.delete(noteKey(id));
			} catch {
				return toolError(
					`Could not delete note "${id}" right now. Nothing was deleted. Try delete_note again.`,
				);
			}

			handler.notify.resourcesChanged();

			return {
				content: [{ type: "text", text: `Deleted note "${note.title}" (${note.id}).` }],
				structuredContent: { id: note.id, title: note.title, deleted: true as const },
			};
		},
	);

	// One template covers every saved note at note://<id>. Resources are
	// read-only: reading a URI never creates, updates or deletes a note.
	server.registerResource(
		"notes",
		new ResourceTemplate("note://{id}", {
			list: async () => {
				const notes = await listAllNotes();
				return {
					resources: notes.map((note) => ({
						uri: noteUri(note.id),
						name: note.title,
						title: note.title,
						description: `Account note in the ${note.category} category.`,
						mimeType: "text/markdown",
						annotations: {
							audience: ["user" as const],
							lastModified: note.createdAt,
						},
					})),
				};
			},
		}),
		{
			title: "Account notes",
			description:
				"Each saved account note as a read-only markdown resource, addressed by its note ID.",
			mimeType: "text/markdown",
		},
		async (uri, variables) => {
			const parsedId = NoteId.safeParse(variables.id);
			if (!parsedId.success) {
				throw new ResourceNotFoundError(
					uri.href,
					`No note resource found at "${uri.href}". Call list_notes to find a valid note ID.`,
				);
			}
			const lookup = await readNote(parsedId.data);
			if (lookup.status === "error") {
				throw new Error(`Could not read note resource "${uri.href}" right now.`);
			}
			if (lookup.status === "missing") {
				throw new ResourceNotFoundError(
					uri.href,
					`No note resource found at "${uri.href}". Call list_notes to find a valid note ID.`,
				);
			}
			const note = lookup.note;
			return {
				contents: [
					{
						uri: uri.href,
						mimeType: "text/markdown",
						text: `# ${note.title}\n\nCategory: ${note.category}\nCreated: ${note.createdAt}\n\n${note.body}`,
					},
				],
			};
		},
	);

	server.registerPrompt(
		"summarize_notes",
		{
			title: "Summarize notes",
			description:
				"Ask the model to summarize saved account notes, optionally only those with a particular tag.",
			argsSchema: SummarizeNotesPromptInput,
		},
		({ tag }) => {
			const trimmedTag = tag?.trim();
			const instruction =
				trimmedTag !== undefined && trimmedTag.length > 0
					? `Summarize my saved account notes with the tag "${trimmedTag}". First call list_notes to find the notes (use the category filter when the tag is customer, sales, follow_up or general), then read each matching note in full with get_note or its note://{id} resource. Group the main points, open action items and anything urgent. Name the notes you used. If no saved notes match that tag, say so; do not invent details.`
					: "Summarize all my saved account notes. First call list_notes to find them, then read each note in full with get_note or its note://{id} resource. Group the main points, open action items and anything urgent. Name the notes you used. If no notes are saved, say so; do not invent details.";
			return {
				description: trimmedTag
					? `Summarize saved account notes tagged "${trimmedTag}"`
					: "Summarize all saved account notes",
				messages: [
					{
						role: "user" as const,
						content: { type: "text" as const, text: instruction },
					},
				],
			};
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
