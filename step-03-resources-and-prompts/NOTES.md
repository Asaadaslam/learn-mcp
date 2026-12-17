https://learn-mcp-step-03.asaadaslam.workers.dev/mcp

## How to run, test and deploy
- Run: `npm run dev` (from `step-03-resources-and-prompts/`)
- Test: `npm run typecheck`, `npm test`
- Deploy: `npx cf deploy` (after `npx cf auth login`)

## Tool, resource or prompt
- `create_note` is a tool. The model chooses it to save a note and change stored data.
- `list_notes` is a tool. The model chooses it to find notes and page through summaries.
- `get_note` is a tool. The model chooses it to read one note by ID. It overlaps with the note resource, but the tool is for model-driven work and the resource is for user-selected context.
- `delete_note` is a tool. The model chooses it to remove a note, so it changes data and is destructive.
- `note://{id}` is a resource. It is read-only note data at a URI that the host or user can list, read and attach.
- `summarize_notes` is a prompt. It is a user-picked message template with an optional tag and no side effects.
- The list-changed notification is part of the resource feature. It tells subscribed clients that the resource list changed after a note is created or deleted.
- Nothing should move for this step. In a real product, the summary instructions could become a skill over MCP in step 10; keep the prompt here to learn the prompt primitive.

## Decisions
- The test prompt asked for a "pricing" category, but the create_note tool only allows customer, sales, follow_up and general. I filed the note "Pricing" under "sales", because pricing belongs with orders and sales. I kept the note as it is.

## Local notification test
- All my curl tests ran successfully.

## Claude (claude.ai) results
- Connector added: step-03 URL. Step-02 connector removed.
- `list_notes` tool ran and returned the notes list.
- The `summarize_notes` prompt was found in the chat box menu (+ menu / slash menu).

## ChatGPT results
- Custom MCP server added: yes.
- `list_notes`, `get_note` and the summary were run by writing prompts in the chat box.
- Resources in ChatGPT: I did not see one.



## Reflection

1. What I learned:
In this step I learned that an MCP server can offer three different things: tools, resources and prompts. The model chooses which tool to call, the app or the user chooses which resource to attach, and the user chooses which prompt to run. Because of this, the same notes can be reached in three ways, and picking the right one depends on who should be in control.

2. What was hard and how I got past it:
The hardest part was that my test prompt asked for a "pricing" category, but the create_note tool only allows customer, sales, follow_up and general. I found the mismatch when I tested in Claude, and instead of deleting the note I filed it under "sales" and wrote the decision in NOTES.md. I also found that some clients do not show resources or prompts clearly, so I recorded what I actually saw in each client instead of guessing.

3. What I will learn next on my own:
Next I want to understand how sign-in works, because right now anyone who knows the URL can read and write notes. I also want to learn how skills served over MCP work in practice, since MCP prompts are rarely used today and skills seem to be the newer way to package reusable instructions.