# Step 01 notes: Hello, world

Live server: https://learn-mcp-step-01.asaadaslam.workers.dev/mcp

## What this server is

A stateless remote MCP server on Cloudflare Workers, served at `/mcp` with `createMcpHandler` (`agents/mcp/server`) and MCP SDK v2 (`@modelcontextprotocol/server`). Each request gets a fresh `McpServer` with two read-only tools: `greet` and `get_time`. There is no authentication yet.

## Run locally

From `step-01-hello-world/`:

```bash
npm install
npm run dev
```

`npm run dev` runs `cf dev` and serves the server at `http://localhost:5173/mcp`.

Inspect it with the MCP Inspector in another terminal:

```bash
npx @modelcontextprotocol/inspector
```

Choose **Streamable HTTP** and connect to `http://localhost:5173/mcp`. Or use the CLI:

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:5173/mcp --method tools/list
npx @modelcontextprotocol/inspector --cli http://localhost:5173/mcp --method tools/call --tool-name greet --tool-arg name=Ayesha
```

## Test

```bash
npm run typecheck
npm test
```

`npm test` runs Vitest in the Workers runtime through `@cloudflare/vitest-plugin`. The three tests check the tool list, both tools plus the bad-timezone error, and 20 concurrent `greet` calls staying separate.

## Deploy

Sign in once and approve the prompt in your browser:

```bash
npx cf auth login
```

Then deploy from `step-01-hello-world/`:

```bash
npm run deploy
```

`npm run deploy` runs `cf deploy` and publishes the Worker `learn-mcp-step-01`. Its MCP endpoint is:

```text
https://learn-mcp-step-01.<your-subdomain>.workers.dev/mcp
```

For this deployment the URL is the live server shown at the top. In Claude, add it as a custom connector with **No sign-in**; in ChatGPT, add it as a custom MCP server with **No authentication**.


#Reflection – Step 01

1. What did I learn?

I learned how to build a remote MCP server using TypeScript and Cloudflare Workers. I understood how Claude and ChatGPT connect to an MCP server through Streamable HTTP using a public `/mcp` URL. I also learned about MCP tools, their names, descriptions, and input schemas through the `greet` and `get_time` tools. One important concept I learned is why a fresh `McpServer` should be created for every request to prevent users' data from mixing.

2. What difficulties did I face, and how did I solve them?

I faced some setup and connection issues during this step. One issue occurred when I ran the Cloudflare deploy command from the repository root instead of the `step-01-hello-world` folder. I solved it by running the command from the correct project directory. I also faced a connection issue with the MCP Inspector, which required checking the local development server and using the correct MCP endpoint and also authentication issue in claudeflare which was resoolved by using link in email.

3. What would I like to learn next on my own?

I would like to learn how authentication and authorization work in remote MCP servers and how to protect tools from unauthorized access. I also want to understand how tool names, descriptions, and input schemas influence an AI model's decision when selecting a tool. In the next steps, I want to explore Better Auth, D1, and more advanced MCP tool design.