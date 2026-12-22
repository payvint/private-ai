import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Effects } from "../../../../../src/core/effects.ts";
import type { OpContext } from "../../../../../src/core/ops.ts";
import { briefOp } from "../../../../../src/workflows/training/plan/brief/op.ts";
import { BRIEF_FIELDS_ID } from "../../../../../src/store/brief-fields.ts";
import { GOAL_ID } from "../../../../../src/store/goal.ts";
import { insertMemoryVersion } from "../../../../../src/store/memory.ts";
import { createTask } from "../../../../../src/store/tasks.ts";
import { recordTraining, type Training } from "../../../../../src/store/trainings.ts";
import type { WorkflowDeps } from "../../../../../src/workflows/core/deps.ts";
import { testDatabase } from "../../../../channels/telegram/fakes.ts";

const NOW = "2026-12-16T12:00:00.000Z";
const DAY = 86_400_000;
const ALL_FIELDS = ["goal", "raceType", "weeksToGo", "sessionsPerWeek", "level", "distances", "paces", "trend"];
/** Each run's days before now: this week three times, last week, two weeks back, and one in week -7, the last one the brief sums up. */
const DAYS_AGO = [0, 1, 2, 9, 16, 50];

/** A synthetic run, with canary text in what you wrote and in the felt note, and a heart rate. The public part must not show any of them. */
function run(over: Partial<Training> = {}): Training {
	return { sport: "run", distanceKm: 8, seconds: 2640, hr: 169, felt: "CANARY-FELT", words: "CANARY-WORDS in Hyde Park", sets: [], ...over };
}

const RUNS: Training[] = [run(), run({ distanceKm: 5, seconds: 1800, hr: 150 }), run({ distanceKm: 12, seconds: 4200, hr: 158 }), run(), run({ distanceKm: 18 }), run({ distanceKm: 6 })];

describe("the training brief op: its labels, and what is public (ticket 19)", () => {
	let scratch: ReturnType<typeof testDatabase>;
	let op: ReturnType<typeof briefOp>;
	let context: OpContext;

	const setFields = (fields: string[]): void => {
		insertMemoryVersion(scratch.db, { id: BRIEF_FIELDS_ID, kind: "fact", body: JSON.stringify(fields), label: "private", at: NOW });
	};

	const setGoal = (): void => {
		const goal = { race: "10k", distanceKm: 10, seconds: 3000, day: "2027-02-27" };
		insertMemoryVersion(scratch.db, { id: GOAL_ID, kind: "fact", body: JSON.stringify(goal), label: "private", at: NOW });
	};

	const brief = async (): Promise<{ publicLines: string[]; privateLines: string[]; needsFields: boolean }> =>
		(await op.run(context, {})) as { publicLines: string[]; privateLines: string[]; needsFields: boolean };

	beforeEach(() => {
		scratch = testDatabase();
		const deps = { db: scratch.db, now: () => new Date(NOW), zone: undefined, log: { write: () => undefined } } as unknown as WorkflowDeps;
		op = briefOp(deps);
		context = { task: 1, input: {}, step: "brief", effects: {} as Effects } as unknown as OpContext;
		RUNS.forEach((training, index) => {
			const task = `t${index + 1}`;
			createTask(scratch.db, { id: task, plan: {}, at: NOW });
			const at = new Date(Date.parse(NOW) - (DAYS_AGO[index] ?? 0) * DAY - 3 * 3_600_000).toISOString();
			recordTraining(scratch.db, { task, at, training });
		});
	});

	afterEach(() => {
		scratch.remove();
	});

	it("runs on the Mac, takes no inputs, makes no effect, and labels its public lines public and the rest private", () => {
		expect(op.name).toBe("training.brief");
		expect(op.label).toBe("building your training brief");
		expect(op.where).toBe("mac");
		expect(op.effects).toEqual([]);
		expect(op.inputs).toEqual({});
		expect(op.outputs).toEqual({ publicLines: "public", privateLines: "private", needsFields: "private" });
	});

	it("with no answer about the fields, nothing is public: every line is private, and the op says the question is open", async () => {
		setGoal();
		const result = await brief();
		expect(result.publicLines).toEqual([]);
		expect(result.needsFields).toBe(true);
		expect(result.privateLines.join("\n")).toContain("race: 10k");
		expect(result.privateLines.join("\n")).toContain("not answered yet");
	});

	it("with every field approved, the public lines hold no date, heart rate, felt note, words or place", async () => {
		setGoal();
		setFields(ALL_FIELDS);
		const result = await brief();
		expect(result.needsFields).toBe(false);
		expect(result.privateLines.join("\n")).not.toContain("not answered yet");
		expect(result.publicLines.length).toBeGreaterThan(0);
		const text = result.publicLines.join("\n");
		expect(text).toContain("week 0, run: 25.0 km");
		expect(text).toContain("week -1, run: 8.0 km");
		expect(text).toContain("week -7, run: 6.0 km");
		expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/u);
		expect(text).not.toMatch(/January|February|March|April|May|June|July|August|September|October|November|December/u);
		expect(text).not.toMatch(/Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/u);
		for (const heartRate of ["169", "150", "158"]) expect(text).not.toContain(heartRate);
		expect(text).not.toContain("CANARY");
		expect(text).not.toContain("Hyde Park");
		expect(text).not.toContain("2027");
	});

	it("a field turned off never appears in the public lines, and the goal's race still does", async () => {
		setGoal();
		setFields(ALL_FIELDS.filter((name) => name !== "distances"));
		const text = (await brief()).publicLines.join("\n");
		expect(text).not.toMatch(/week -?\d+, (run|longest run):/u);
		expect(text).toContain("race: 10k");
	});

	it("with no field approved, the public lines are empty, and the answer counts as given", async () => {
		setGoal();
		setFields([]);
		const result = await brief();
		expect(result.publicLines).toEqual([]);
		expect(result.privateLines.join("\n")).toContain("race: 10k");
		expect(result.needsFields).toBe(false);
	});

	it("without a goal the brief still runs: the goal line says so, and nothing about a goal is public", async () => {
		setFields(ALL_FIELDS);
		const result = await brief();
		expect(result.privateLines.join("\n")).toContain("no goal set yet");
		expect(result.publicLines.join("\n")).not.toContain("race:");
	});
});
