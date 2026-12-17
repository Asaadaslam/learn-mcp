import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-03",
		compatibilityDate: "2026-12-17",
		entrypoint,
		env: {
			// Created with: npx cf kv namespaces create --title learn-mcp-step-03-notes
			NOTES: bindings.kv({ id: "4b21a386df224cd1888bdf8e794f3906" }),
		},
	},
});
