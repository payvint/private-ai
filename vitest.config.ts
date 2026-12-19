import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

/** A folder of this run's own, so no test can reach your data (src/config.ts). */
const scratch = join(tmpdir(), `private-ai-test-${process.pid}`);

export default defineConfig({
	test: {
		include: ["test/**/*.test.ts"],
		env: {
			PRIVATE_AI_ROOT: join(scratch, "PrivateAI"),
			PRIVATE_AI_OUTBOX: join(scratch, "outbox"),
			PRIVATE_AI_TMP: join(scratch, "tmp"),
			PRIVATE_AI_CLAUDE_STEPS: join(scratch, "steps"),
			PRIVATE_AI_NUTRITION: join(scratch, "nutrition.db"),
			// A closed port: no test can reach a real model.
			PRIVATE_AI_OLLAMA_URL: "http://127.0.0.1:9",
			// Importing an entry point runs nothing: tests call its functions themselves.
			PRIVATE_AI_HOST_IMPORT: "1",
			PRIVATE_AI_HOOK_IMPORT: "1",
		},
	},
});
