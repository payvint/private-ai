import { afterEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import type { Effects } from "../../../../src/core/effects.ts";
import type { OpContext } from "../../../../src/core/ops.ts";
import type { Written } from "../../../../src/workflows/training/log/act.ts";
import { briefOf, evaluateOp, loggedOf, sessionsOf } from "../../../../src/workflows/training/log/evaluate.ts";
import { putMemory } from "../../../../src/store/memory.ts";
import { type ExerciseSet, recordTraining, trainingsOf, type Training } from "../../../../src/store/trainings.ts";
import type { WorkflowDeps } from "../../../../src/workflows/core/deps.ts";
import { testDatabase } from "../../../channels/telegram/fakes.ts";

const NOW = Date.UTC(2026, 11, 15, 8);
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW - days * DAY).toISOString();
const SENT = at(0);

/** A run of 10 km in the given minutes. */
const run = (minutes: number, extra: Partial<Training> = {}): Training => ({ sport: "run", distanceKm: 10, seconds: minutes * 60, words: "run 10 km", sets: [], ...extra });

/** One set of a lift, with its reps and load when given. */
const lift = (name: string, reps: number, kg?: number): Training => ({
	sport: "strength",
	words: name,
	sets: [{ exercise: name, reps, ...(kg === undefined ? {} : { kg }) }],
});

let scratch: { db: DatabaseSync; remove: () => void } | undefined;

afterEach(() => {
	scratch?.remove();
	scratch = undefined;
});

/** A database with the given trainings stored for each task, each done at the given days back. */
function storedWith(list: Array<{ task: string; days: number; training: Training }>): DatabaseSync {
	scratch = testDatabase();
	for (const item of list) recordTraining(scratch.db, { task: item.task, at: at(item.days), training: item.training });
	return scratch.db;
}

/** The evaluate op's context and inputs, for one logged training stored under task "9". */
function evaluate(db: DatabaseSync, written: Written[], question: unknown = null) {
	const deps = { db, zone: "UTC" } as unknown as WorkflowDeps;
	const context = { task: 9, input: {}, step: "evaluate", effects: {} as Effects } as unknown as OpContext;
	return evaluateOp(deps).run(context, { written, question, sentAt: SENT });
}

describe("briefOf and loggedOf: the words the reply is written from, and which stored row each log is", () => {
	it("the brief is the words, with how it felt when you said so", () => {
		expect(briefOf({ ...run(55), felt: "hard" })).toBe("run 10 km (hard)");
		expect(briefOf(run(55))).toBe("run 10 km");
	});

	it("a removal stores no row, and a change does: a log takes the row after the ones before it", () => {
		const a = run(55);
		const b = run(56);
		const rows = [
			{ id: 11, task: "9", sport: "run", words: "", sets: [], at: SENT },
			{ id: 12, task: "9", sport: "run", words: "", sets: [], at: SENT },
		] as never[];
		expect(loggedOf([{ kind: "removed", at: SENT }, { kind: "log", at: SENT, training: a }], rows)).toEqual([{ id: 11, training: a }]);
		expect(loggedOf([{ kind: "updated", at: SENT, training: b }, { kind: "log", at: SENT, training: a }], rows)).toEqual([{ id: 12, training: a }]);
	});
});

describe("sessionsOf: an exercise's history as its sessions", () => {
	it("the sets of one task and time are one session, with the reps added up and the top load", () => {
		const history: ExerciseSet[] = [
			{ task: "a", at: at(2), set: { exercise: "bench", reps: 10, kg: 50 } },
			{ task: "a", at: at(2), set: { exercise: "bench", reps: 5, kg: 60 } },
			{ task: "a", at: at(2), set: { exercise: "bench", reps: 5, kg: 55 } },
			{ task: "b", at: at(1), set: { exercise: "bench", reps: 8 } },
		];
		expect(sessionsOf(history)).toEqual([
			{ task: "a", at: at(2), reps: 20, kg: 60 },
			{ task: "b", at: at(1), reps: 8 },
		]);
	});
});

describe("evaluateOp: each logged training's facts, from the stored trainings and the goal", () => {
	it("a removal evaluates nothing", () => {
		const db = storedWith([{ task: "1", days: 1, training: run(57) }]);
		return evaluate(db, [{ kind: "removed", at: SENT }]).then((out) => expect(out).toEqual({ evaluated: [] }));
	});

	it("a sure log next to a question is still evaluated", async () => {
		const db = storedWith([
			{ task: "1", days: 1, training: run(57) },
			{ task: "9", days: 0, training: run(55) },
		]);
		const out = (await evaluate(db, [{ kind: "log", at: SENT, training: run(55) }], { question: "Log it?" })) as { evaluated: unknown[] };
		expect(out.evaluated).toHaveLength(1);
	});

	it("a run against two similar runs: the distance and the pace against the usual", async () => {
		const db = storedWith([
			{ task: "1", days: 1, training: run(57) },
			{ task: "2", days: 2, training: run(58) },
			{ task: "9", days: 0, training: run(55, { words: "run 10 km in 55 min" }) },
		]);
		const out = await evaluate(db, [{ kind: "log", at: SENT, training: run(55, { words: "run 10 km in 55 min" }) }]);
		expect(out).toEqual({
			evaluated: [
				{
					brief: "run 10 km in 55 min",
					facts: [
						"distance 10.0 km, about your usual 10.0 km over the last 2 runs.",
						"pace 5:30 /km, 15 s per km faster than your usual 5:45 over the last 2 runs.",
					],
				},
			],
		});
		expect(trainingsOf(db, "9")).toHaveLength(1);
	});

	it("a lift against the earlier sessions of its exercise: the reps against the usual", async () => {
		const db = storedWith([
			{ task: "1", days: 1, training: lift("pull ups", 30) },
			{ task: "2", days: 2, training: lift("pull ups", 30) },
			{ task: "9", days: 0, training: lift("pull ups", 36) },
		]);
		const out = await evaluate(db, [{ kind: "log", at: SENT, training: lift("pull ups", 36) }]);
		expect(out).toEqual({ evaluated: [{ brief: "pull ups", facts: ["pull ups 36 reps, 6 more than your usual 30 over the last 2 sessions."] }] });
	});

	it("with a goal, a run also has the goal's weeks, the goal pace and the longest run's share", async () => {
		const db = storedWith([{ task: "1", days: 1, training: run(57) }, { task: "9", days: 0, training: run(55) }]);
		putMemory(db, {
			id: "profile.goal",
			kind: "fact",
			label: "private",
			at: SENT,
			body: JSON.stringify({ race: "half marathon", distanceKm: 21.0975, seconds: 6300, day: "2027-04-12" }),
		});
		const out = await evaluate(db, [{ kind: "log", at: SENT, training: run(55) }]);
		const facts = (out as { evaluated: Array<{ facts: string[] }> }).evaluated[0]?.facts ?? [];
		expect(facts).toContain("Goal: half marathon, 16 weeks to go.");
		expect(facts).toContain("Goal pace 4:59 /km (1:45:00 for 21.1 km).");
		expect(facts).toContain("Longest run in the last 28 days: 10.0 km, 47% of the half marathon (21.1 km).");
	});
});
