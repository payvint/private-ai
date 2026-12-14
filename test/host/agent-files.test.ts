import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { localModelFiles, writeLocalModelFiles } from "../../src/host/agent-files.ts";
import { modeOf } from "../helpers.ts";

const model = { baseUrl: "http://127.0.0.1:11434/v1", id: "model-a", contextWindow: 16_000, compactAt: 12_000 };

describe("localModelFiles", () => {
	it("points ollama at this Mac and names the model in models.json", () => {
		const models = JSON.parse(localModelFiles(model)["models.json"] ?? "{}");
		expect(models.providers.ollama.baseUrl).toBe("http://127.0.0.1:11434/v1");
		expect(models.providers.ollama.api).toBe("openai-completions");
		expect(models.providers.ollama.models).toEqual([{ id: "model-a", contextWindow: 16_000, maxTokens: CONFIG.models.local.maxTokens }]);
	});

	it("compacts at the chosen point, through a setting for this model", () => {
		const settings = JSON.parse(localModelFiles(model)["settings.json"] ?? "{}");
		expect(settings.compaction.enabled).toBe(true);
		// The context compacts once it passes contextWindow - reserveTokens, which is 12,000 here.
		expect(settings.compaction.modelOverrides["ollama/model-a"].reserveTokens).toBe(4_000);
	});

	it("keeps no login in auth.json", () => {
		expect(localModelFiles(model)["auth.json"]).toBe("{}\n");
	});

	it("refuses an endpoint that is not on this Mac", () => {
		expect(() => localModelFiles({ ...model, baseUrl: "https://api.example.com/v1" })).toThrow("this Mac");
		expect(() => localModelFiles({ ...model, baseUrl: "http://10.0.0.5:11434" })).toThrow("this Mac");
	});

	it("refuses a compaction point outside the context window", () => {
		expect(() => localModelFiles({ ...model, compactAt: 16_000 })).toThrow("inside the context window");
		expect(() => localModelFiles({ ...model, compactAt: 0 })).toThrow("inside the context window");
	});
});

describe("writeLocalModelFiles", () => {
	let folder: string;
	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), "private-ai-agent-files-"));
	});
	afterEach(() => {
		rmSync(folder, { recursive: true, force: true });
	});

	it("writes the three files, each with mode 0600, in a folder with mode 0700", () => {
		const agentDir = join(folder, "agent");
		writeLocalModelFiles(agentDir, model);
		for (const name of ["models.json", "auth.json", "settings.json"]) {
			expect(modeOf(join(agentDir, name))).toBe(0o600);
			expect(readFileSync(join(agentDir, name), "utf8").length).toBeGreaterThan(0);
		}
		expect(statSync(agentDir).mode & 0o777).toBe(0o700);
	});

	it("rewrites a file that was there, and sets its mode back to 0600", () => {
		const agentDir = join(folder, "agent");
		writeLocalModelFiles(agentDir, model);
		writeLocalModelFiles(agentDir, { ...model, id: "model-b" });
		expect(readFileSync(join(agentDir, "models.json"), "utf8")).toContain("model-b");
		expect(modeOf(join(agentDir, "models.json"))).toBe(0o600);
	});
});
