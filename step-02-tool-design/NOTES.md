# Step 02 notes: Designing Good Tools

Live server: https://learn-mcp-step-02.asaadaslam.workers.dev/mcp
Route: FDE Hackathon
Hours: total 6

## What I built and how to run it

This step replaced the step 01 demo tools (`greet` and `get_time`) with a notes toolset stored in a Cloudflare Workers KV namespace bound as `NOTES`:

- `list_notes` returns short note summaries with optional category filtering and cursor pagination.
- `get_note` returns one full note by its ID.
- `create_note` saves a new note with a title, body and category.
- `delete_note` permanently removes one note by its ID.

Each note is stored in KV under a key like `note:<uuid>` as JSON. The tools use tight Zod schemas, structured output plus a short text summary, honest annotations, and clear error results for missing notes or invalid input.

The deliberately badly designed comparison example is in `src/bad-tool-example.ts` (not registered in the live server), with an explanation in `BAD-VS-GOOD.md`.

From `step-02-tool-design/`:

```bash
npm install
npm run dev
```

`npm run dev` runs `cf dev` and serves the server locally at `http://localhost:5173/mcp`.

Test and inspect:

```bash
npm run typecheck
npm test
npx @modelcontextprotocol/inspector
```

Choose **Streamable HTTP** and connect to `http://localhost:5173/mcp`. Or use the CLI:

```bash
npx @modelcontextprotocol/inspector --cli https://learn-mcp-step-02.asaadaslam.workers.dev/mcp --method tools/list
npx @modelcontextprotocol/inspector --cli https://learn-mcp-step-02.asaadaslam.workers.dev/mcp --method tools/call --tool-name list_notes --tool-arg limit=5
```

Deploy:

```bash
npx cf auth login
npm run deploy
```

This deploys the Worker `learn-mcp-step-02` with its own KV binding, so step 01 remains separate.

## My decisions

- I used Workers KV instead of a module-level `Map` in Worker memory, because deployed Workers can run many copies across locations and any request may reach a different copy. KV is shared and durable, and its eventual consistency is acceptable for these notes.
- I kept the four tools separate so each can have its own schema and annotations: the read tools are marked `readOnlyHint: true`, `delete_note` is marked `destructiveHint: true`, and `create_note` is marked as a non-destructive write.
- I made the input schemas precise with required fields, length limits and a category enum so invalid calls fail early with useful errors.
- I kept the bad example separate and unregistered so it does not affect the live notes tools.
- I left the bootcamp-owned `README.md` unchanged.


## Reflection

- What I learned: I learned how to design better MCP tools using clear names, descriptions, and input schemas. I also understood structured outputs, tool annotations, error handling, and how Cloudflare Workers KV stores data across requests.
- What was hard, and how I got past it: First I faced difficulty understanding the overall concept, then the challenging part was understanding how to design tool schemas, handle errors, and use Workers KV instead of storing data in memory. I overcame these challenges by reviewing the concepts, following the implementation steps, and testing the tools.
- What I will learn next on my own: I would like to learn more about MCP security, authentication, and authorization, and understand how to build more reliable MCP servers that can safely handle real-world business data.
