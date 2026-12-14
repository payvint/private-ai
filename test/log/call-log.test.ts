import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordCall } from "../../src/log/call-log.ts";
import { openDatabase } from "../../src/store/database.ts";
import { createTask } from "../../src/store/tasks.ts";
import { scratchFolder } from "../helpers.ts";

const STARTED = "2026-12-13T09:00:00Z";
const ENDED = "2026-12-13T09:00:04Z";

describe("recordCall", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	let db: DatabaseSync;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-log-");
		db = openDatabase(join(scratch.path, "private-ai.db"));
		createTask(db, { id: "t1", plan: null, at: STARTED });
	});
	afterEach(() => {
		db.close();
		scratch.remove();
	});

	it("records a Claude call with its request, response, tokens, plan usage and manifest", () => {
		const id = recordCall(db, {
			task: "t1",
			step: "2",
			side: "claude",
			mode: "claude",
			provider: "fake-provider",
			model: "fake-model",
			effort: "high",
			request: { prompt: "hello" },
			response: [{ type: "text", text: "hi" }],
			tokens: { input: 10, output: 5, cache: 2 },
			cost: 0.01,
			planUsage: { used: 3 },
			startedAt: STARTED,
			endedAt: ENDED,
			manifest: { parts: ["system", "prompt"] },
			labels: ["public"],
			gatewayDecision: "allowed",
		});
		const row = db.prepare("SELECT * FROM calls WHERE id = ?").get(id);
		expect(row).toMatchObject({
			task_id: "t1",
			step: "2",
			side: "claude",
			mode: "claude",
			effort: "high",
			input_tokens: 10,
			output_tokens: 5,
			cache_tokens: 2,
			cost: 0.01,
			started_at: STARTED,
			ended_at: ENDED,
			gateway_decision: "allowed",
		});
		expect(JSON.parse(String(row?.request))).toEqual({ prompt: "hello" });
		expect(JSON.parse(String(row?.plan_usage))).toEqual({ used: 3 });
		expect(JSON.parse(String(row?.labels))).toEqual(["public"]);
	});

	it("records a local call with NULL for what it doesn't have, and no cost", () => {
		const id = recordCall(db, {
			side: "mac",
			mode: "local",
			provider: "fake-provider",
			model: "fake-model",
			request: { prompt: "local" },
			cost: 0,
			startedAt: STARTED,
			endedAt: ENDED,
			gatewayDecision: "allowed",
		});
		const row = db.prepare("SELECT * FROM calls WHERE id = ?").get(id);
		expect(row).toMatchObject({
			task_id: null,
			step: null,
			effort: null,
			response: null,
			input_tokens: null,
			plan_usage: null,
			manifest: null,
			labels: null,
			cost: 0,
		});
	});

	it("refuses a side or a mode it doesn't know", () => {
		const base = {
			provider: "fake-provider",
			model: "fake-model",
			request: {},
			cost: 0,
			startedAt: STARTED,
			endedAt: ENDED,
			gatewayDecision: "allowed",
		};
		expect(() => recordCall(db, { ...base, side: "cloud" as unknown as "mac", mode: "local" })).toThrow();
		expect(() => recordCall(db, { ...base, side: "mac", mode: "remote" as unknown as "local" })).toThrow();
		expect(db.prepare("SELECT COUNT(*) AS n FROM calls").get()).toMatchObject({ n: 0 });
	});
});
