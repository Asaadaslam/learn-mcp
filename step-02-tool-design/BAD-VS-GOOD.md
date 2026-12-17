# Bad tool vs good tool: `save_data` and `create_note`

The deliberately bad example is in `src/bad-tool-example.ts`. It is **not registered** in `src/index.ts`, so the live server still exposes only the four good notes tools.

Both examples try to save a note. The good `create_note` tool gets called correctly more often because its name, description, schema and result do the prompting for the model.

| Part of the tool | Bad: `save_data` | Good: `create_note` |
| --- | --- | --- |
| Name | `save_data` does not say **what** is saved or when to use it | `create_note` names the action and the object clearly |
| Description | None | Says it saves a new account note about a customer, sales conversation or follow-up; says when to use it; says it creates rather than edits |
| Required fields | None; every field is optional | `title`, `body` and `category` are required |
| String limits | Unlimited; any string passes | `title` is trimmed, 1–120 characters; `body` is trimmed, 1–5000 characters |
| Category | Any string | Enum: `customer`, `sales`, `follow_up` or `general` |
| Extra fields | `.passthrough()` silently accepts unknown fields and passes them to the handler | Zod's normal object schema strips unknown fields before the handler runs |
| Output | Text `Saved` only; no ID or structured result | Structured note with ID, title, body, category and creation time, plus a text confirmation |
| Annotations | Missing | Read/write hints set clearly; `create_note` is not read-only, not destructive and not idempotent |
| Error handling | Missing fields quietly become `Untitled`, an empty body or `general` | Invalid input returns a recoverable validation error listing the allowed values or limits |

## Why the good version is called correctly more often

1. **The model chooses from the metadata.** It cannot read the handler implementation. With `save_data` and no description, the model has to guess what the tool stores, whether it is for notes, and whether it should overwrite something. With `create_note`, the name and description match the user's words ("add a note about Karachi Foods") and rule out the nearby tools (`get_note`, `list_notes`, `delete_note`).

2. **A tight schema stops wrong calls early.** `create_note` tells the model exactly which arguments are required and what values are valid. A wrong category, blank title or overlong body is rejected before any KV write, and the validation message tells the model what to change. `save_data` accepts almost anything, so mistakes become bad stored data instead of a fixable error.

3. **Optional fields invite omissions.** Because every `save_data` field is optional, a model can call it with no arguments and the handler will store an empty note called `Untitled`. The schema gives the model no signal about what is important.

4. **The result confirms what happened.** `create_note` returns the new note's ID and fields in structured content, so the model can tell the user exactly what was saved and reuse the ID later. `save_data` returns only `Saved`, so the model cannot verify the save or mention the note ID.

5. **Annotations help the host present the action safely.** `create_note` marks itself as a non-destructive write. Missing annotations leave the host guessing whether the tool is safe, read-only or destructive, which can make permission prompts less predictable.

In short: the good tool is easier to choose (clear name and description), easier to call with the right arguments (required fields, limits and an enum), and easier to recover from when the call is wrong (clear validation errors). The bad tool pushes all of that guessing onto the model and the user.
