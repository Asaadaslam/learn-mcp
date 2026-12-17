import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { env, exports } from "cloudflare:workers";
import { beforeEach, expect, it } from "vite-plus/test";

// Send the client's HTTP requests straight to this Worker's fetch handler,
// the same path a remote client takes to the deployed /mcp URL.
function connect(options?: { modern?: boolean }): Promise<Client> {
	const transport = new StreamableHTTPClientTransport(new URL("https://example.com/mcp"), {
		fetch: (input, init) => {
			const request = input instanceof Request ? input : new Request(input, init);
			return exports.default.fetch(request);
		},
	});
	const client = new Client(
		{ name: "step-03-test", version: "1.0.0" },
		options?.modern ? { versionNegotiation: { mode: { pin: "2026-07-28" } } } : undefined,
	);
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

it("lists notes as resources, advertises the template and reads a note's text", async () => {
	const client = await connect();
	try {
		const created = await client.callTool({
			name: "create_note",
			arguments: {
				title: "Karachi Foods price list",
				body: "Called Ali at Karachi Foods; wants a price list on Friday.",
				category: "sales",
			},
		});
		const note = created.structuredContent as {
			id: string;
			title: string;
			body: string;
			category: string;
			createdAt: string;
		};

		const { resources } = await client.listResources();
		const resource = resources.find((entry) => entry.uri === `note://${note.id}`);
		expect(resource).toMatchObject({
			uri: `note://${note.id}`,
			name: note.title,
			title: note.title,
			mimeType: "text/markdown",
			annotations: {
				audience: ["user"],
				lastModified: note.createdAt,
			},
		});

		const { resourceTemplates } = await client.listResourceTemplates();
		expect(resourceTemplates).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					name: "notes",
					uriTemplate: "note://{id}",
					title: "Account notes",
					mimeType: "text/markdown",
				}),
			]),
		);

		const read = await client.readResource({ uri: `note://${note.id}` });
		expect(read.contents).toHaveLength(1);
		expect(read.contents[0]).toMatchObject({
			uri: `note://${note.id}`,
			mimeType: "text/markdown",
		});
		const text = "text" in read.contents[0] ? read.contents[0].text : "";
		expect(text).toContain(note.title);
		expect(text).toContain(note.body);
		expect(text).toContain("sales");
	} finally {
		await client.close();
	}
});

it("rejects reads of missing or malformed note resources", async () => {
	const client = await connect();
	try {
		await expect(client.readResource({ uri: `note://${crypto.randomUUID()}` })).rejects.toThrow(
			/No note (resource )?found/i,
		);

		await expect(client.readResource({ uri: "note://not-a-note-id" })).rejects.toThrow(
			/No note (resource )?found/i,
		);
	} finally {
		await client.close();
	}
});

it("offers the summarize_notes prompt with an optional tag", async () => {
	const client = await connect();
	try {
		const { prompts } = await client.listPrompts();
		const prompt = prompts.find((entry) => entry.name === "summarize_notes");
		expect(prompt).toMatchObject({
			name: "summarize_notes",
			title: "Summarize notes",
		});
		expect(prompt?.arguments).toEqual([
			expect.objectContaining({
				name: "tag",
				required: false,
			}),
		]);

		const allNotes = await client.getPrompt({ name: "summarize_notes" });
		expect(allNotes.messages).toHaveLength(1);
		expect(allNotes.messages[0].role).toBe("user");
		const allText =
			allNotes.messages[0].content.type === "text" ? allNotes.messages[0].content.text : "";
		expect(allText).toContain("all my saved account notes");
		expect(allText).toContain("list_notes");
		expect(allText).toContain("get_note");
		expect(allText).toContain("note://{id}");

		const salesNotes = await client.getPrompt({
			name: "summarize_notes",
			arguments: { tag: "sales" },
		});
		const salesText =
			salesNotes.messages[0].content.type === "text" ? salesNotes.messages[0].content.text : "";
		expect(salesText).toContain('the tag "sales"');
		expect(salesText).toContain("list_notes");
		expect(salesText).toContain("note://{id}");

		const blankTag = await client.getPrompt({
			name: "summarize_notes",
			arguments: { tag: "   " },
		});
		const blankText =
			blankTag.messages[0].content.type === "text" ? blankTag.messages[0].content.text : "";
		expect(blankText).toContain("all my saved account notes");
	} finally {
		await client.close();
	}
});

it("accepts a modern subscriptions/listen stream for resource changes", async () => {
	const listener = await connect({ modern: true });
	try {
		const subscription = await listener.listen({ resourcesListChanged: true });
		try {
			expect(subscription.honoredFilter).toEqual({ resourcesListChanged: true });
		} finally {
			await subscription.close();
		}
	} finally {
		await listener.close();
	}
});

it("removes deleted notes from resources/list", async () => {
	const client = await connect();
	try {
		const created = await client.callTool({
			name: "create_note",
			arguments: {
				title: "Temporary note",
				body: "This note is deleted later in the test.",
				category: "general",
			},
		});
		const note = created.structuredContent as { id: string };

		const beforeDelete = await client.listResources();
		expect(beforeDelete.resources.map((entry) => entry.uri)).toContain(`note://${note.id}`);

		await client.callTool({ name: "delete_note", arguments: { id: note.id } });

		const afterDelete = await client.listResources();
		expect(afterDelete.resources.map((entry) => entry.uri)).not.toContain(`note://${note.id}`);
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
