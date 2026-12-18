import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONFIG, DEFAULT_OLLAMA_URL, paths } from "../src/config.ts";

describe("paths", () => {
	it("defaults to your private folder, the outbox in AI_Work, and the local queue", () => {
		const p = paths({}, "/Users/you");
		expect(p.root).toBe("/Users/you/PrivateAI");
		expect(p.data).toBe("/Users/you/PrivateAI/data");
		expect(p.database).toBe("/Users/you/PrivateAI/data/private-ai.db");
		expect(p.tasks).toBe("/Users/you/PrivateAI/data/tasks.db");
		expect(p.backups).toBe("/Users/you/PrivateAI/data/backups");
		expect(p.logs).toBe("/Users/you/PrivateAI/data/logs");
		expect(p.inbox).toBe("/Users/you/PrivateAI/data/inbox");
		expect(p.config).toBe("/Users/you/PrivateAI/config");
		expect(p.outbox).toBe("/Users/you/AI_Work/private-ai-live/outbox");
		expect(p.ollamaUrl).toBe("http://127.0.0.1:11434");
	});

	it("takes the folders and the model URL from the environment", () => {
		const p = paths({ PRIVATE_AI_ROOT: "/tmp/a", PRIVATE_AI_OUTBOX: "/tmp/b", PRIVATE_AI_OLLAMA_URL: "https://127.0.0.1:1" }, "/Users/you");
		expect(p.root).toBe("/tmp/a");
		expect(p.database).toBe("/tmp/a/data/private-ai.db");
		expect(p.outbox).toBe("/tmp/b");
		expect(p.ollamaUrl).toBe("https://127.0.0.1:1");
	});

	it("takes the temporary folder from the environment", () => {
		expect(paths({ PRIVATE_AI_TMP: "/tmp/t" }, "/Users/you").tmp).toBe("/tmp/t");
	});

	it("treats an empty variable as unset", () => {
		const p = paths({ PRIVATE_AI_ROOT: "", PRIVATE_AI_OUTBOX: "", PRIVATE_AI_OLLAMA_URL: "" }, "/Users/you");
		expect(p.root).toBe("/Users/you/PrivateAI");
		expect(p.outbox).toBe("/Users/you/AI_Work/private-ai-live/outbox");
		expect(p.ollamaUrl).toBe(DEFAULT_OLLAMA_URL);
	});

	it("refuses relative folders", () => {
		expect(() => paths({ PRIVATE_AI_ROOT: "PrivateAI" }, "/Users/you")).toThrow("PRIVATE_AI_ROOT must be an absolute path");
		expect(() => paths({ PRIVATE_AI_OUTBOX: "./outbox" }, "/Users/you")).toThrow("PRIVATE_AI_OUTBOX must be an absolute path");
	});

	it("refuses a model URL that isn't http or https", () => {
		for (const value of ["127.0.0.1:11434", "file:///tmp/x", "not a url"]) {
			expect(() => paths({ PRIVATE_AI_OLLAMA_URL: value }, "/Users/you")).toThrow("PRIVATE_AI_OLLAMA_URL must be an http or https URL");
		}
	});

	it("uses your home folder and the process environment when none are given", () => {
		const p = paths();
		expect(p.root).toBe(process.env.PRIVATE_AI_ROOT);
		expect(paths({}).root).toBe(join(homedir(), "PrivateAI"));
	});
});

describe("the test setup", () => {
	it("points every path at a temporary folder, and models at a closed port", () => {
		const p = paths();
		for (const path of [p.root, p.data, p.config, p.outbox]) {
			expect(path.startsWith(tmpdir())).toBe(true);
			expect(path.startsWith(join(homedir(), "PrivateAI"))).toBe(false);
		}
		expect(p.ollamaUrl).toBe("http://127.0.0.1:9");
	});
});

describe("the answer labels and the still-unsure line", () => {
	it("the weight answers have their labels and line, as non-empty text", () => {
		for (const text of [CONFIG.weight.yesLabel, CONFIG.weight.noLabel, CONFIG.weight.neitherLabel, CONFIG.weight.stillUnsureText]) {
			expect(typeof text).toBe("string");
			expect(text.trim()).not.toBe("");
		}
		expect([CONFIG.weight.yesLabel, CONFIG.weight.noLabel, CONFIG.weight.neitherLabel]).toEqual(["Yes", "No", "Neither"]);
	});
});
