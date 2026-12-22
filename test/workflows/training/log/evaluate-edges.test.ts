import { afterEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import type { Effects } from "../../../../src/core/effects.ts";
import type { OpContext } from "../../../../src/core/ops.ts";
import { evaluateOp } from "../../../../src/workflows/training/log/evaluate.ts";
import { putMemory } from "../../../../src/store/memory.ts";
import { recordTraining, type Training } from "../../../../src/store/trainings.ts";
import type { WorkflowDeps } from "../../../../src/workflows/core/deps.ts";
import { testDatabase } from "../../../channels/telegram/fakes.ts";

const NOW = Date.UTC(2026, 11, 15, 8);
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW - days * DAY).toISOString();
const SENT = at(0);
const GOAL = { race: "half marathon", distanceKm: 21.0975, seconds: 6300, day: "2027-04-12" };

let scratch: { db: DatabaseSync; remove: () => void } | undefined;
afterEach(() => {
	scratch?.remove();
	scratch = undefined;
});

const run = (km: number, minutes: number, extra: Partial<Training> = {}): Training => ({ sport: "run", distanceKm: km, seconds: minutes * 60, words: `run ${km} km`, sets: [], ...extra });


/** Stores the trainings given (each under its task, at its days back), with the goal, and evaluates the last one, logged under task "9". */
async function evaluateLast(list: Array<{ task: string; days: number; training: Training }>): Promise<string[]> {
	scratch = testDatabase();
	putMemory(scratch.db, { id: "profile.goal", kind: "fact", label: "private", at: SENT, body: JSON.stringify(GOAL) });
	for (const item of list) recordTraining(scratch.db, { task: item.task, at: at(item.days), training: item.training });
	const last = list[list.length - 1]?.training ?? run(0, 0);
	const deps = { db: scratch.db, zone: "UTC" } as unknown as WorkflowDeps;
	const context = { task: 9, input: {}, step: "evaluate", effects: {} as Effects } as unknown as OpContext;
	const out = await evaluateOp(deps).run(context, { written: [{ kind: "log", at: SENT, training: last }], question: null, sentAt: SENT });
	return (out as { evaluated: Array<{ facts: string[] }> }).evaluated[0]?.facts ?? [];
}

describe("the longest run in the recent window", () => {
	it("the longest run of the window counts, and only runs of the sport in the window before this one", async () => {
		const facts = await evaluateLast([
			{ task: "1", days: 5, training: run(10, 60) },
			{ task: "2", days: 20, training: run(15, 90) },
			{ task: "3", days: 40, training: run(30, 180) },
			{ task: "4", days: 10, training: run(50, 200, { sport: "bike" }) },
			{ task: "5", days: 12, training: run(40, 150, { distanceKm: undefined }) },
			{ task: "6", days: -1, training: run(35, 170) },
			{ task: "9", days: 0, training: run(10, 60) },
		]);
		expect(facts).toContain("Longest run in the last 28 days: 15.0 km, 71% of the half marathon (21.1 km).");
	});

	it("a run exactly at the start of the window counts", async () => {
		const facts = await evaluateLast([
			{ task: "1", days: 28, training: run(16, 100) },
			{ task: "9", days: 0, training: run(10, 60) },
		]);
		expect(facts).toContain("Longest run in the last 28 days: 16.0 km, 76% of the half marathon (21.1 km).");
	});

	it("when this run has no distance and there is no other run in the window, there is no longest-run line", async () => {
		const facts = await evaluateLast([{ task: "9", days: 0, training: run(10, 60, { distanceKm: undefined }) }]);
		expect(facts.some((fact) => fact.startsWith("Longest run"))).toBe(false);
	});
});

describe("the goal's progress for a run", () => {
	it("a run with no time has no pace line", async () => {
		const facts = await evaluateLast([{ task: "9", days: 0, training: run(10, 60, { seconds: undefined }) }]);
		expect(facts.some((fact) => fact.startsWith("This run"))).toBe(false);
	});

	it("a bike session gets no goal lines", async () => {
		const facts = await evaluateLast([{ task: "9", days: 0, training: { sport: "bike", distanceKm: 40, seconds: 5400, words: "bike", sets: [] } }]);
		expect(facts.some((fact) => fact.startsWith("Goal:") || fact.startsWith("This run"))).toBe(false);
	});
});

describe("the evaluation's own edges", () => {
	/** Evaluates the logs given against the trainings stored under task "9", and returns the evaluated list. */
	async function evaluateLogs(stored: Training, logs: Training[]): Promise<unknown[]> {
		scratch = testDatabase();
		recordTraining(scratch.db, { task: "9", at: at(0), training: stored });
		const deps = { db: scratch.db, zone: "UTC" } as unknown as WorkflowDeps;
		const context = { task: 9, input: {}, step: "evaluate", effects: {} as Effects } as unknown as OpContext;
		const written = logs.map((training) => ({ kind: "log" as const, at: SENT, training }));
		const out = await evaluateOp(deps).run(context, { written, question: null, sentAt: SENT });
		return (out as { evaluated: unknown[] }).evaluated;
	}

	it("a logged row that is not stored in the window gives no facts", async () => {
		scratch = testDatabase();
		recordTraining(scratch.db, { task: "9", at: at(400), training: run(10, 60) });
		const deps = { db: scratch.db, zone: "UTC" } as unknown as WorkflowDeps;
		const context = { task: 9, input: {}, step: "evaluate", effects: {} as Effects } as unknown as OpContext;
		const out = await evaluateOp(deps).run(context, { written: [{ kind: "log", at: SENT, training: run(10, 60) }], question: null, sentAt: SENT });
		expect(out).toEqual({ evaluated: [] });
	});

	it("more logs than stored rows: the extra log is not evaluated", async () => {
		expect(await evaluateLogs(run(10, 60), [run(10, 60), run(11, 66)])).toHaveLength(1);
	});
});

describe("sessionsOf: holds", () => {
	it("a session adds up its hold seconds, and a session with no holds has none", async () => {
		const { sessionsOf } = await import("../../../../src/workflows/training/log/evaluate.ts");
		const sessions = sessionsOf([
			{ task: "a", at: at(2), set: { exercise: "handstand", seconds: 15 } },
			{ task: "a", at: at(2), set: { exercise: "handstand", seconds: 20 } },
			{ task: "b", at: at(1), set: { exercise: "handstand", reps: 5 } },
		]);
		expect(sessions).toEqual([
			{ task: "a", at: at(2), reps: 0, seconds: 35 },
			{ task: "b", at: at(1), reps: 5 },
		]);
	});
});
