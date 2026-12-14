import { describe, expect, it, vi } from "vitest";

const calls: { prompt: string; options: Record<string, unknown> }[] = [];

vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
	query: (params: { prompt: string; options: Record<string, unknown> }) => {
		calls.push(params);
		return (async function* () {
			yield { type: "result", subtype: "success" };
		})();
	},
}));

describe("the SDK adapter", () => {
	it("passes the prompt and the options to the SDK's query, and yields its messages", async () => {
		const { sdkQuery } = await import("../../src/models/claude-sdk.ts");
		const messages: unknown[] = [];
		for await (const message of sdkQuery({ prompt: "p", options: { model: "haiku" } })) messages.push(message);
		expect(calls).toEqual([{ prompt: "p", options: { model: "haiku" } }]);
		expect(messages).toEqual([{ type: "result", subtype: "success" }]);
	});
});
