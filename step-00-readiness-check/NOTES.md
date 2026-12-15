# Step 00: Readiness Check — My Results

Tool versions:

- Node v24.19.0
- npm 10.2.0
- git 2.44.0.windows.1
- wrangler 4.169.0

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | Pending until I push |


| 2. The terminal | Passed | The version commands and the environment variable test: moved into my fork's folder with `cd`, ran the four version commands, set and read back `STOCKROOM_ENV`, and saw a new terminal window lose it because it is not inherited across windows. |


| 3. Reading TypeScript | Passed | Read the `checkStock` function and answered the three questions without running it:
**1. What does `checkStock({ sku: "A-1", quantity: 2.5 }, url)` return, and why?**

It returns `{ ok: false, message: "sku and a positive whole quantity are required" }` because the Zod schema requires quantity to be a positive integer. Since 2.5 is not a whole number, validation fails and the function returns before calling the API.

**2. Why is there an `await` before `fetch`?**

`fetch` is asynchronous and returns a Promise. The `await` keyword waits for the server response before the function continues to check it.

**3. What does it return if the stock service answers 404?**

It returns `{ ok: false, message: "Stock service answered 404" }` because a 404 response makes `res.ok` false, so the function enters the error-handling condition. |


| 4. HTTP, JSON and APIs | Passed | Ran `curl -i https://api.github.com/repos/panaversity/learn-mcp` (with `curl.exe` in PowerShell), pointed out the `200` status, the `application/json; charset=utf-8` `content-type` header and `"default_branch": "main"` in the JSON body, and said that a missing repo would give `404 Not Found`. Read [14.7 JSON and REST APIs](https://agentfactory.panaversity.org/building-ai-workers/structuring-programs/json-and-rest-apis/) (parts of a request, what JSON is, status codes and where the key goes). |


| 5. SQL basics | Passed | Predicted the query on the two tables: one row, `Karachi Foods | 500`, because `WHERE` drops order 12 before grouping and `orders.customer_id` is a foreign key on `customers.id`. Read [19.2 What are tables, rows and keys?](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/tables-rows-and-keys-from-zero/) and [19.3 How do you read SQL an agent wrote?](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/reading-sql/) (blocks on joins, and counting rows or values). |


| 6. Keeping secrets safe | Passed | Found the `.dev.vars` lines in `.gitignore`, and said that a Worker reads `NEON_URL` locally from `.dev.vars` (gitignored, with `.dev.vars.example` committed instead) and in production from a secret set with `wrangler secret put`; if I pushed a real key, the first thing is to rotate it, making a new key and revoking the old one, because deleting the commit is not enough. Read [14.7 JSON and REST APIs](https://agentfactory.panaversity.org/building-ai-workers/structuring-programs/json-and-rest-apis/) (where the key goes), field guide F0, F1 and F6, and [17.8 How do you put a connector online safely?](https://agentfactory.panaversity.org/building-ai-workers/connectors-and-mcp/securing-a-remote-server/). |


| 7. Working with Claude in a Claude project | Not passed: Claude project not available on my plan; I tried Claude Desktop but could not connect it to a model, so I practised the same skills (plan mode, approving or refusing commands, no AI commits) in OpenCode | [12.1 From a chat to a coding agent](https://agentfactory.panaversity.org/building-ai-workers/agentic-coding/from-chat-to-coding-agent/), [12.3 Permissions, and plan before you act](https://agentfactory.panaversity.org/building-ai-workers/agentic-coding/permissions-and-plan/), [12.6 Many sessions at once](https://agentfactory.panaversity.org/building-ai-workers/agentic-coding/many-sessions/) and [12.8 How today's tools realize it](https://agentfactory.panaversity.org/building-ai-workers/agentic-coding/both-ai-vendors/); and [16.1 From a prompt you repeat to a skill](https://agentfactory.panaversity.org/building-ai-workers/skills-and-plugins/from-a-prompt-to-a-skill/) on what a skill is and how it starts.