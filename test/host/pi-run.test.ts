import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeLocalModelFiles } from "../../src/host/agent-files.ts";
import type { HostEvent } from "../../src/host/extension.ts";
import { answerText, runPrompt } from "../../src/host/pi-run.ts";
import { type FakeOllama, serveFakeOllama } from "./fake-ollama.ts";

const MODEL = "fake-local-model";
const MARKER = "MARKER-7f3c";
let fake: FakeOllama;
let scratch: string;

beforeAll(async () => {
	fake = await serveFakeOllama();
	scratch = mkdtempSync(join(tmpdir(), "private-ai-pi-run-"));
});

afterAll(() => {
	fake.server.close();
	rmSync(scratch, { recursive: true, force: true });
});

function agentFolder(name: string): string {
	const agentDir = join(scratch, name);
	writeLocalModelFiles(agentDir, { baseUrl: fake.baseUrl, id: MODEL, contextWindow: 16_000, compactAt: 12_000 });
	return agentDir;
}

describe("runPrompt", () => {
	it("answers through the local model, and records the events of the request", async () => {
		const events: HostEvent[] = [];
		const answer = await runPrompt({ agentDir: agentFolder("plain"), modelId: MODEL, prompt: "say pong", record: (e) => events.push(e) });
		expect(answer).toBe("pong");
		expect(events).toContainEqual({ kind: "provider-request", markerSent: false, messages: expect.any(Number) });
		expect(events).toContainEqual({ kind: "message-end", role: "assistant" });
	});

	it("sends what the context event returns, not what the session held", async () => {
		const events: HostEvent[] = [];
		await runPrompt({ agentDir: agentFolder("marked"), modelId: MODEL, prompt: "say pong", marker: MARKER, record: (e) => events.push(e) });
		expect(events).toContainEqual({ kind: "provider-request", markerSent: true, messages: expect.any(Number) });
		expect(fake.bodies.at(-1)).toContain(MARKER);
	});

	it("refuses a model that is not configured", async () => {
		await expect(
			runPrompt({ agentDir: agentFolder("missing"), modelId: "not-configured", prompt: "x", record: () => undefined }),
		).rejects.toThrow("is not configured");
	});
});

describe("answerText", () => {
	it("reads the last assistant text, joined, and nothing for a message without text", () => {
		expect(
			answerText([
				{ role: "user", content: "hi" },
				{ role: "assistant", content: [{ type: "text", text: "po" }, { type: "text", text: "ng" }] },
			]),
		).toBe("pong");
		expect(answerText([{ role: "assistant", content: "plain" }])).toBe("");
		expect(answerText([{ role: "user", content: "hi" }])).toBe("");
		expect(answerText([{ role: "assistant", content: [{ type: "thinking", thinking: "x" }] }])).toBe("");
	});
});
