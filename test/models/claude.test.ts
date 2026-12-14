import { describe, expect, it } from "vitest";
import { optionsFor, readReply, runClaudeStep, type SdkMessage } from "../../src/models/claude.ts";
import type { ClaudeEntry } from "../../src/models/table.ts";
import { fakeProxy, fakeQuery, successResult } from "../fakes/claude-query.ts";
import { scratchFolder } from "../helpers.ts";

const entry: ClaudeEntry = {
	side: "claude",
	model: "haiku",
	effort: "low",
	cap: { model: "sonnet", effort: "medium" },
	tools: "web",
	maxTurns: 3,
	maxBudgetUsd: 0.25,
};
const items = [
	{ label: "public", part: "rules" as const, text: "Rules here." },
	{ label: "public", part: "content" as const, text: "Find a fact." },
];
const schema = { type: "object", properties: { answer: { type: "string" } } } as const;

describe("the options of a Claude step", () => {
	it("gives web tools to a research step, and none to a plan", () => {
		const web = optionsFor({ entry, level: { model: "haiku", effort: "low" }, items }, "http://127.0.0.1:9", "/tmp/x", "u");
		expect(web).toMatchObject({ tools: ["WebSearch", "WebFetch"], allowedTools: ["WebSearch", "WebFetch"] });
		const plan = optionsFor({ entry: { ...entry, tools: "none" }, level: { model: "sonnet", effort: "medium" }, items }, "http://127.0.0.1:9", "/tmp/x", "u");
		expect(plan).toMatchObject({ tools: [], allowedTools: [] });
	});

	it("sets the rules as the system prompt, the limits, and no settings or session on disk", () => {
		const options = optionsFor({ entry, level: { model: "haiku", effort: "low" }, items }, "http://127.0.0.1:9", "/tmp/x", "u");
		expect(options).toMatchObject({
			model: "haiku",
			effort: "low",
			systemPrompt: "Rules here.",
			permissionMode: "dontAsk",
			settingSources: [],
			persistSession: false,
			cwd: "/tmp/x",
			maxTurns: 3,
			maxBudgetUsd: 0.25,
			env: { USER: "u", ANTHROPIC_BASE_URL: "http://127.0.0.1:9" },
		});
		expect(options).not.toHaveProperty("outputFormat");
	});

	it("passes the schema as the output format when the step has one", () => {
		const options = optionsFor({ entry, level: { model: "haiku", effort: "low" }, items, schema }, "http://127.0.0.1:9", "/tmp/x", "u");
		expect(options.outputFormat).toEqual({ type: "json_schema", schema });
	});
});

describe("reading the end of a call", () => {
	it("reads the text, the structured output, the cost, the tokens and the plan's usage", () => {
		const messages: SdkMessage[] = [
			{ type: "rate_limit_event", rate_limit_info: { status: "allowed" } },
			successResult({ structured_output: { answer: "ok" } }),
		];
		const reply = readReply(messages);
		expect(reply).toMatchObject({
			text: "fake answer",
			structured: { answer: "ok" },
			cost: 0.01,
			tokens: { input: 40, output: 9, cache: 5 },
			planUsage: { status: "allowed" },
		});
		expect(reply.failure).toBeUndefined();
	});

	it("reports a call that ended without success, or without a result", () => {
		expect(readReply([successResult({ subtype: "error_max_turns" })]).failure).toBe("the call ended: error_max_turns");
		expect(readReply([successResult({ is_error: true })]).failure).toBe("the call ended: success");
		expect(readReply([{ type: "assistant" }]).failure).toBe("the call ended without a result");
	});

	it("reads a result with no usage or cost as zero", () => {
		const reply = readReply([{ type: "result", subtype: "success", result: 5 }]);
		expect(reply).toMatchObject({ text: "", cost: 0, tokens: {} });
	});
});

describe("running a Claude step", () => {
	it("runs the query with the options, through the proxy, and keeps the request and the proxy's records", async () => {
		const query = fakeQuery([successResult({ structured_output: { answer: "ok" } })]);
		const proxy = fakeProxy([{ time: "t", kind: "request", url: "/v1/messages", headers: {}, body: "{}" }]);
		const folder = scratchFolder("pai-claude-");
		const released: string[] = [];
		const reply = await runClaudeStep(
			{ query: query.query, startProxy: proxy.start, newFolder: () => folder.path, releaseFolder: (p) => released.push(p), user: "u" },
			{ entry, level: { model: "haiku", effort: "low" }, items, schema },
		);
		folder.remove();
		expect(query.calls[0]?.prompt).toBe("Find a fact.");
		expect(query.calls[0]?.options.systemPrompt).toBe("Rules here.");
		expect(reply.structured).toEqual({ answer: "ok" });
		expect(reply.proxy).toHaveLength(1);
		expect(reply.request).toMatchObject({ prompt: "Find a fact." });
		expect(proxy.closed).toBe(1);
		expect(released).toEqual([folder.path]);
	});

	it("keeps what it streamed when the query throws, and says so without the error's text", async () => {
		const query = fakeQuery([successResult({ total_cost_usd: 0.4 })], { throwAfter: 1 });
		const proxy = fakeProxy();
		const folder = scratchFolder("pai-claude-");
		const reply = await runClaudeStep(
			{ query: query.query, startProxy: proxy.start, newFolder: () => folder.path, releaseFolder: () => undefined, user: "u" },
			{ entry, level: { model: "haiku", effort: "low" }, items },
		);
		folder.remove();
		expect(reply.failure).toBe("the call threw");
		expect(reply.response).toHaveLength(1);
		expect(reply.cost).toBe(0.4);
		expect(JSON.stringify(reply)).not.toContain("failed on the way");
		expect(proxy.closed).toBe(1);
	});
});
