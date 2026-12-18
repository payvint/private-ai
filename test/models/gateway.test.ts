import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Klass, Lane } from "../../src/core/classes.ts";
import { type GatewayOptions, runStep } from "../../src/models/gateway.ts";
import { ollamaClient } from "../../src/models/ollama.ts";
import { tableFrom, scaleFrom } from "../../src/models/table.ts";
import type { AppEvent } from "../../src/log/app-log.ts";
import { recordCall } from "../../src/log/call-log.ts";
import { openDatabase } from "../../src/store/database.ts";
import type { DatabaseSync } from "node:sqlite";
import { count, scratchFolder } from "../helpers.ts";
import { fakeProxy, fakeQuery, successResult } from "../fakes/claude-query.ts";
import { chatReply, type FakeOllama, serveFakeOllama } from "../fakes/ollama-native.ts";
import type { StepRequest } from "../../src/models/types.ts";
import type { ProxyRecord } from "../../src/models/proxy.ts";

const NOW = new Date("2026-12-14T10:00:00.000Z");
const claudeScale = { order: ["haiku", "sonnet", "opus"], efforts: ["low", "medium", "high"] };
const rawTable = {
	local: { side: "mac" },
	research: {
		side: "claude",
		model: "haiku",
		effort: "low",
		cap: { model: "sonnet", effort: "medium" },
		tools: "web",
		maxTurns: 3,
		maxBudgetUsd: 0.25,
	},
	plan: {
		side: "claude",
		model: "sonnet",
		effort: "medium",
		cap: { model: "opus", effort: "high" },
		tools: "none",
		maxTurns: 3,
		maxBudgetUsd: 0.5,
	},
};
const schema = { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] } as const;
const publicItem = { label: "public", part: "content" as const, text: "Find a public fact." };
const privateItem = { label: "private", part: "content" as const, text: "a private sentence" };
const RAW_TRAFFIC: ProxyRecord[] = [
	{ time: "t", kind: "request", method: "POST", url: "/v1/messages", headers: {}, body: "{}" },
	{ time: "t", kind: "response", status: 200, headers: {}, body: "{}" },
];

interface Harness {
	options: GatewayOptions;
	db: DatabaseSync;
	events: AppEvent[];
	query: ReturnType<typeof fakeQuery>;
}

describe("the model gateway", () => {
	let scratch: { path: string; remove: () => void };
	let ollama: FakeOllama;
	let db: DatabaseSync;
	let events: AppEvent[];

	beforeEach(async () => {
		scratch = scratchFolder("pai-gateway-");
		ollama = await serveFakeOllama(() => chatReply('{"answer":"ok"}'));
		db = openDatabase(join(scratch.path, "log.db"));
		events = [];
	});
	afterEach(async () => {
		db.close();
		await ollama.close();
		scratch.remove();
	});

	function build(overrides: Partial<GatewayOptions> & { query?: ReturnType<typeof fakeQuery>; records?: ProxyRecord[] } = {}): Harness {
		const query = overrides.query ?? fakeQuery([successResult({ structured_output: { answer: "ok" } })]);
		const scale = scaleFrom(claudeScale);
		const options: GatewayOptions = {
			db,
			table: tableFrom(rawTable, scale),
			scale,
			monthlyCapUsd: 5,
			localModel: "local-model",
			local: ollamaClient({ url: ollama.url, maxTokens: 64, contextWindow: 4096 }),
			claude: {
				query: query.query,
				startProxy: fakeProxy(overrides.records ?? RAW_TRAFFIC).start,
				newFolder: () => {
					const folder = join(scratch.path, `step-${Math.random().toString(36).slice(2)}`);
					mkdirSync(folder);
					return folder;
				},
				releaseFolder: () => undefined,
				user: "tester",
			},
			log: { write: (event) => events.push(event) },
			now: () => NOW,
			...overrides,
		};
		return { options, db, events, query };
	}

	const step = (overrides: Partial<StepRequest> & { kind: string; items: StepRequest["items"] }): StepRequest => ({
		klass: "answer" as Klass,
		...overrides,
	});

	function rows(): Record<string, unknown>[] {
		return db.prepare("SELECT * FROM calls").all() as Record<string, unknown>[];
	}

	it("writes the release, the model and the settings into the manifest, and saves the part texts", async () => {
		const { options, db: store } = build({ release: "release-1", settings: { reasoning: "low", maxTokens: 64 } });
		const manifest = { version: 1, moment: "start", parts: [], tokens: 0 };
		const texts = [{ version: "abcdef012345", name: "goal", label: "public", text: publicItem.text }];
		await runStep(options, step({ kind: "local", items: [publicItem], temperature: 0, manifest, texts }));
		const [row] = rows();
		expect(JSON.parse(String(row?.manifest))).toMatchObject({
			release: "release-1",
			model: "local-model",
			settings: { temperature: 0, reasoning: "low", maxTokens: 64 },
		});
		expect(store.prepare("SELECT text FROM context_texts WHERE hash = ?").get("abcdef012345")).toEqual({ text: publicItem.text });
	});

	it("writes a Claude step's own effort into its manifest, not the local model's settings", async () => {
		const { options } = build({ release: "release-1", settings: { reasoning: "high", maxTokens: 64 } });
		const manifest = { version: 1, moment: "start", parts: [], tokens: 0 };
		await runStep(options, step({ kind: "research", items: [publicItem], schema, manifest }));
		const [row] = rows();
		expect(JSON.parse(String(row?.manifest))).toMatchObject({ model: "haiku", settings: { temperature: null, reasoning: "low", maxTokens: null } });
	});

	it("runs a Mac step on the local model, and writes a full record of it", async () => {
		const { options } = build();
		const outcome = await runStep(options, step({ kind: "local", items: [privateItem] }));
		expect(outcome).toMatchObject({ status: "done", value: '{"answer":"ok"}' });
		const [row] = rows();
		expect(row).toMatchObject({ side: "mac", mode: "local", provider: "ollama", model: "local-model", gateway_decision: "allowed" });
		expect(row?.input_tokens).toBe(12);
		expect(row?.labels).toBe('["private"]');
		expect(ollama.requests).toHaveLength(1);
	});

	it("runs a Mac step even when the monthly cap is used up, since it costs nothing", async () => {
		const { options } = build({ monthlyCapUsd: 0 });
		const outcome = await runStep(options, step({ kind: "local", items: [publicItem] }));
		expect(outcome).toMatchObject({ status: "done" });
		expect(ollama.requests).toHaveLength(1);
	});

	it("writes no manifest for a step that has none", async () => {
		const { options } = build();
		await runStep(options, step({ kind: "research", items: [publicItem] }));
		expect(rows()[0]?.manifest).toBeNull();
	});

	it("returns a parsed value for a Mac step with a schema", async () => {
		const { options } = build();
		const outcome = await runStep(options, step({ kind: "local", items: [privateItem], schema }));
		expect(outcome).toMatchObject({ status: "done", value: { answer: "ok" } });
	});

	it("fails a Mac step whose text is not JSON, and still writes its record", async () => {
		ollama.requests.length = 0;
		const bad = await serveFakeOllama(() => chatReply("not json"));
		const { options } = build({ local: ollamaClient({ url: bad.url, maxTokens: 64, contextWindow: 4096 }) });
		const outcome = await runStep(options, step({ kind: "local", items: [privateItem], schema }));
		await bad.close();
		expect(outcome).toMatchObject({ status: "failed", reason: "the output is not JSON" });
		expect(rows()[0]?.gateway_decision).toBe("allowed; failed: the output is not JSON");
		expect(events).toContainEqual(expect.objectContaining({ level: "error", component: "gateway", code: "call.failed" }));
	});

	it("fails a reply that ran out of output", async () => {
		const short = await serveFakeOllama(() => chatReply("", { done_reason: "length" }));
		const { options } = build({ local: ollamaClient({ url: short.url, maxTokens: 1, contextWindow: 4096 }) });
		const outcome = await runStep(options, step({ kind: "local", items: [publicItem] }));
		await short.close();
		expect(outcome).toMatchObject({ status: "failed", reason: "the model ran out of output before it finished" });
	});

	it("records a Mac call that threw, and logs it with its code only", async () => {
		const broken = await serveFakeOllama(() => ({ status: 500, json: {} }));
		const { options } = build({ local: ollamaClient({ url: broken.url, maxTokens: 64, contextWindow: 4096 }) });
		const outcome = await runStep(options, step({ kind: "local", items: [publicItem] }));
		await broken.close();
		expect(outcome).toMatchObject({ status: "failed", reason: "the call threw" });
		expect(rows()).toHaveLength(1);
		expect(rows()[0]).toMatchObject({ side: "mac", provider: "ollama", model: "local-model" });
		expect(events).toContainEqual(expect.objectContaining({ level: "error", component: "gateway", code: "call.threw" }));
	});

	it("runs a Claude step on public items, checks its structured output and keeps the raw traffic", async () => {
		const { options, query } = build();
		const outcome = await runStep(options, step({ kind: "research", items: [publicItem], schema }));
		expect(outcome).toMatchObject({ status: "done", value: { answer: "ok" } });
		expect(query.calls).toHaveLength(1);
		const [row] = rows();
		expect(row).toMatchObject({ side: "claude", mode: "claude", provider: "claude-code-sdk", model: "haiku", effort: "low" });
		expect(row?.cost).toBe(0.01);
		const sent = JSON.parse(String(row?.request)) as { raw: ProxyRecord[] };
		expect(sent.raw.map((record) => record.kind)).toEqual(["request"]);
		const got = JSON.parse(String(row?.response)) as { messages: unknown; raw: ProxyRecord[] };
		expect(got.raw.map((record) => record.kind)).toEqual(["response"]);
		expect(got).toHaveProperty("messages");
	});

	it("refuses a Claude step holding a private item: nothing is sent, and the log keeps the label, not the text", async () => {
		const { options, query } = build();
		const outcome = await runStep(options, step({ kind: "research", items: [publicItem, privateItem] }));
		expect(outcome).toMatchObject({ status: "refused", reason: "item 1 is labelled private, not public" });
		expect(query.calls).toHaveLength(0);
		const [row] = rows();
		expect(row).toMatchObject({ side: "claude", request: "null", model: "haiku", effort: "low", gateway_decision: "refused: item 1 is labelled private, not public" });
		expect(JSON.stringify(rows())).not.toContain("a private sentence");
		expect(events).toContainEqual(expect.objectContaining({ level: "warn", component: "gateway", code: "gateway.refused" }));
	});

	it("refuses an ask above the cap without calling Claude", async () => {
		const { options, query } = build();
		const outcome = await runStep(options, step({ kind: "research", items: [publicItem], asked: { model: "opus", effort: "low" } }));
		expect(outcome).toMatchObject({ status: "refused", reason: "asks for a model or effort above the cap, which needs your OK" });
		expect(query.calls).toHaveLength(0);
		expect(rows()[0]).toMatchObject({ model: "opus", effort: "low" });
	});

	it("records the model the plan asked for, within the cap", async () => {
		const { options } = build();
		await runStep(options, step({ kind: "research", items: [publicItem], asked: { model: "sonnet", effort: "medium" } }));
		expect(rows()[0]).toMatchObject({ model: "sonnet", effort: "medium" });
	});

	it("refuses a step before it takes a lane slot, so a refused step never waits in a lane", async () => {
		const lanesSeen: Lane[] = [];
		const { options } = build({
			inLane: async <T>(lane: Lane, _klass: Klass, work: () => Promise<T>) => {
				lanesSeen.push(lane);
				return work();
			},
		});
		const outcome = await runStep(options, step({ kind: "research", items: [publicItem, privateItem] }));
		expect(outcome.status).toBe("refused");
		expect(lanesSeen).toEqual([]);
	});

	it("refuses a step once the monthly cap is reached", async () => {
		recordCall(db, {
			side: "claude",
			mode: "claude",
			provider: "test",
			model: "m",
			request: null,
			cost: 5,
			startedAt: "2026-12-02T00:00:00.000Z",
			endedAt: "2026-12-02T00:00:00.000Z",
			gatewayDecision: "allowed",
		});
		const { options, query } = build({ monthlyCapUsd: 5 });
		const outcome = await runStep(options, step({ kind: "research", items: [publicItem] }));
		expect(outcome).toMatchObject({ status: "refused", reason: "the service's monthly cap on Claude is reached" });
		expect(query.calls).toHaveLength(0);
	});

	it("checks the monthly cap again when the step gets its slot", async () => {
		const { options, query } = build({
			inLane: async <T>(_lane: Lane, _klass: Klass, work: () => Promise<T>) => {
				recordCall(db, {
					side: "claude",
					mode: "claude",
					provider: "test",
					model: "m",
					request: null,
					cost: 9,
					startedAt: NOW.toISOString(),
					endedAt: NOW.toISOString(),
					gatewayDecision: "allowed",
				});
				return work();
			},
		});
		const outcome = await runStep(options, step({ kind: "research", items: [publicItem] }));
		expect(outcome).toMatchObject({ status: "refused", reason: "the service's monthly cap on Claude is reached" });
		expect(query.calls).toHaveLength(0);
	});

	it("fails a Claude step that returned no structured output when it has a schema", async () => {
		const { options } = build({ query: fakeQuery([successResult()]) });
		const outcome = await runStep(options, step({ kind: "research", items: [publicItem], schema }));
		expect(outcome).toMatchObject({ status: "failed", reason: "the call returned no structured output" });
		expect(events).toContainEqual(expect.objectContaining({ level: "error", component: "gateway", code: "call.failed" }));
	});

	it("fails a Claude step that ended in error, and keeps the cost it reported", async () => {
		const { options } = build({ query: fakeQuery([successResult({ subtype: "error_max_budget_usd", total_cost_usd: 0.2 })]) });
		const outcome = await runStep(options, step({ kind: "research", items: [publicItem] }));
		expect(outcome).toMatchObject({ status: "failed", reason: "the call ended: error_max_budget_usd" });
		expect(rows()[0]?.cost).toBe(0.2);
	});

	it("records a Claude call that threw, with its partial traffic", async () => {
		const { options } = build({ query: fakeQuery([successResult()], { throwAfter: 0 }) });
		const outcome = await runStep(options, step({ kind: "research", items: [publicItem] }));
		expect(outcome).toMatchObject({ status: "failed", reason: "the call threw" });
		expect(rows()[0]).toMatchObject({ provider: "claude-code-sdk", model: "haiku", effort: "low", gateway_decision: "allowed; failed: the call threw" });
		expect(events).toContainEqual(expect.objectContaining({ level: "error", component: "gateway", code: "call.failed" }));
	});

	it("records a Claude step whose lane threw, with the model and effort it asked for", async () => {
		const { options } = build({
			inLane: async <T>(_lane: Lane, _klass: Klass, _work: () => Promise<T>): Promise<T> => {
				throw new Error("the lane broke");
			},
		});
		const outcome = await runStep(options, step({ kind: "research", items: [publicItem] }));
		expect(outcome).toMatchObject({ status: "failed", reason: "the call threw" });
		expect(rows()[0]).toMatchObject({
			side: "claude",
			provider: "claude-code-sdk",
			model: "haiku",
			effort: "low",
			gateway_decision: "allowed; failed: the call threw",
		});
		expect(events).toContainEqual(expect.objectContaining({ level: "error", component: "gateway", code: "call.threw" }));
	});

	it("passes each step's lane, class and nightly flag to the lane runner; by default work runs at once", async () => {
		const seen: { lane: Lane; klass: Klass; nightly: boolean }[] = [];
		const { options } = build({
			inLane: async <T>(lane: Lane, klass: Klass, work: () => Promise<T>, nightly: boolean) => {
				seen.push({ lane, klass, nightly });
				return work();
			},
		});
		await runStep(options, step({ kind: "local", items: [publicItem], klass: "background" }));
		await runStep(options, { ...step({ kind: "research", items: [publicItem], klass: "scheduled" }), nightly: true });
		expect(seen).toEqual([
			{ lane: "local", klass: "background", nightly: false },
			{ lane: "claude", klass: "scheduled", nightly: true },
		]);
		const plain = build();
		expect((await runStep(plain.options, step({ kind: "local", items: [publicItem] }))).status).toBe("done");
	});

	it("passes the step's task to the lane runner, so a queued wait can name the task that waits", async () => {
		const owners: Array<string | undefined> = [];
		const { options } = build({
			inLane: async <T>(_lane: Lane, _klass: Klass, work: () => Promise<T>, _nightly: boolean, owner?: string) => {
				owners.push(owner);
				return work();
			},
		});
		await runStep(options, { ...step({ kind: "local", items: [publicItem] }), task: "42" });
		expect(owners).toEqual(["42"]);
	});

	it("throws for a kind that is not in the table", async () => {
		const { options } = build();
		await expect(runStep(options, step({ kind: "nope", items: [publicItem] }))).rejects.toThrow("no model table row named nope");
	});

	it("keeps count of every outcome in the call log", async () => {
		const { options } = build();
		await runStep(options, step({ kind: "local", items: [publicItem] }));
		await runStep(options, step({ kind: "research", items: [privateItem] }));
		expect(count(db, "calls")).toBe(2);
	});
});
