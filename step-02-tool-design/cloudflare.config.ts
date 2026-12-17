import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-02",
		compatibilityDate: "2026-12-16",
		entrypoint,
		env: {
			// Created with: npx cf kv namespaces create --title learn-mcp-step-02-notes
			NOTES: bindings.kv({ id: "9b8a9f35e79a49ed801c227ecf8d4546" }),
		},
	},
});
