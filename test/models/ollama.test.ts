import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { messagesFor, ollamaClient, reasoningOf } from "../../src/models/ollama.ts";
import { chatReply, type FakeOllama, serveFakeOllama } from "../fakes/ollama-native.ts";

const items = [
	{ label: "public", part: "rules" as const, text: "Answer in JSON." },
	{ label: "public", part: "content" as const, text: "Say ok." },
];

describe("the local model client", () => {
	let fake: FakeOllama;
	beforeEach(async () => {
		fake = await serveFakeOllama(() => chatReply('{"answer":"ok"}'));
	});
	afterEach(() => fake.close());

	it("puts the rules in the system message and the content in the user message", () => {
		expect(messagesFor(items)).toEqual([
			{ role: "system", content: "Answer in JSON." },
			{ role: "user", content: "Say ok." },
		]);
		expect(messagesFor([{ label: "public", part: "content", text: "hi" }])).toEqual([{ role: "user", content: "hi" }]);
	});

	it("sends the reasoning setting as think when one is configured, and nothing when none is", async () => {
		await ollamaClient({ url: fake.url, maxTokens: 512, contextWindow: 4096, think: "low" })({ model: "local-model", items });
		expect(JSON.parse(fake.requests[0]?.body ?? "{}")).toMatchObject({ think: "low" });
		await ollamaClient({ url: fake.url, maxTokens: 512, contextWindow: 4096, think: false })({ model: "local-model", items });
		expect(JSON.parse(fake.requests[1]?.body ?? "{}")).toMatchObject({ think: false });
		await ollamaClient({ url: fake.url, maxTokens: 512, contextWindow: 4096 })({ model: "local-model", items });
		expect(JSON.parse(fake.requests[2]?.body ?? "{}")).not.toHaveProperty("think");
	});

	it("sends the temperature when one is given, and leaves the model's default when none is", async () => {
		await ollamaClient({ url: fake.url, maxTokens: 512, contextWindow: 4096 })({ model: "local-model", items, temperature: 0 });
		expect(JSON.parse(fake.requests[0]?.body ?? "{}")).toMatchObject({ options: { temperature: 0 } });
		await ollamaClient({ url: fake.url, maxTokens: 512, contextWindow: 4096 })({ model: "local-model", items });
		expect(JSON.parse(fake.requests[1]?.body ?? "{}").options).not.toHaveProperty("temperature");
	});

	it("reads the reasoning setting from config: off, or a level, and refuses anything else", () => {
		expect(reasoningOf("off")).toBe(false);
		expect(reasoningOf("low")).toBe("low");
		expect(reasoningOf("medium")).toBe("medium");
		expect(reasoningOf("high")).toBe("high");
		expect(() => reasoningOf("maximum")).toThrow("models.local.reasoningEffort must be off, low, medium or high, not maximum");
	});

	it("sends one native chat call with the schema as its format and the output limit from config", async () => {
		const client = ollamaClient({ url: fake.url, maxTokens: 512, contextWindow: 4096 });
		const schema = { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] } as const;
		const reply = await client({ model: "local-model", items, schema });
		const sent = JSON.parse(fake.requests[0]?.body ?? "{}") as Record<string, unknown>;
		expect(fake.requests[0]?.path).toBe("/api/chat");
		expect(sent).toMatchObject({ model: "local-model", stream: false, format: schema, options: { num_predict: 512 } });
		expect(reply.text).toBe('{"answer":"ok"}');
		expect(reply.tokens).toEqual({ input: 12, output: 5 });
		expect(reply.truncated).toBe(false);
	});

	it("sends the context window from config as num_ctx", async () => {
		await ollamaClient({ url: fake.url, maxTokens: 512, contextWindow: 4096 })({ model: "local-model", items });
		expect(JSON.parse(fake.requests[0]?.body ?? "{}")).toMatchObject({ options: { num_ctx: 4096 } });
	});

	it("leaves the format out when the step has no schema", async () => {
		await ollamaClient({ url: fake.url, maxTokens: 64, contextWindow: 4096 })({ model: "m", items });
		expect(JSON.parse(fake.requests[0]?.body ?? "{}")).not.toHaveProperty("format");
	});

	it("flags a reply that ran out of output", async () => {
		const short = await serveFakeOllama(() => chatReply("", { done_reason: "length" }));
		const reply = await ollamaClient({ url: short.url, maxTokens: 1, contextWindow: 4096 })({ model: "m", items });
		expect(reply.truncated).toBe(true);
		await short.close();
	});

	it("throws when ollama answers with an error", async () => {
		const broken = await serveFakeOllama(() => ({ status: 500, json: { error: "no" } }));
		await expect(ollamaClient({ url: broken.url, maxTokens: 1, contextWindow: 4096 })({ model: "m", items })).rejects.toThrow("the local model answered 500");
		await broken.close();
	});

	it("refuses to start for an address that is not this Mac", () => {
		expect(() => ollamaClient({ url: "http://192.168.1.9:11434", maxTokens: 1, contextWindow: 4096 })).toThrow("the local model must answer from this Mac");
	});
});
