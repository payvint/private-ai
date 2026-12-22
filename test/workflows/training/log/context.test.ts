import { describe, expect, it } from "vitest";
import { REPLIED_MARK, trainingLines } from "../../../../src/workflows/training/log/context.ts";
import type { CurrentTraining } from "../../../../src/store/trainings.ts";
import type { WorkflowDeps } from "../../../../src/workflows/core/deps.ts";

const NOW = new Date("2026-12-16T12:00:00.000Z");
const deps = { now: () => NOW, zone: "UTC" } as unknown as WorkflowDeps;

/** A current training of a task, with its id and its time. */
const shown = (id: number, task: string, over: Partial<CurrentTraining> = {}): CurrentTraining => ({
	id,
	task,
	at: "2026-12-16T09:00:00.000Z",
	sport: "run",
	words: "ran 5 km",
	sets: [],
	distanceKm: 5,
	...over,
});

describe("the replied training is marked in the context (ticket 17, round C)", () => {
	it("the marker is a constant, and the line of the replied training has it while the others do not", () => {
		const lines = trainingLines([shown(1, "t-1"), shown(2, "t-2", { sport: "strength", sets: [{ exercise: "pull ups", reps: 10 }] })], "t-2", deps);
		const heads = lines.filter((line) => line.startsWith("#"));
		expect(heads[0]).not.toContain(REPLIED_MARK);
		expect(heads[1]).toContain(REPLIED_MARK);
		expect(REPLIED_MARK).toBe(" (replied to)");
	});

	it("a reply to a message with two trainings marks both of them, and a training of another task is not marked", () => {
		const lines = trainingLines(
			[shown(3, "t-2"), shown(2, "t-1", { sport: "strength", sets: [{ exercise: "pull ups", reps: 10 }] }), shown(1, "t-1")],
			"t-1",
			deps,
		);
		const heads = lines.filter((line) => line.startsWith("#"));
		expect(heads[0]).not.toContain(REPLIED_MARK);
		expect(heads[1]).toContain(REPLIED_MARK);
		expect(heads[2]).toContain(REPLIED_MARK);
	});

	it("sets of holds read as the reply reads them: the same seconds as a count, different seconds listed", () => {
		const hold = (exercise: string, seconds: number) => ({ exercise, seconds });
		const lines = trainingLines(
			[
				shown(1, "t-1", { sport: "strength", sets: Array.from({ length: 10 }, () => hold("handstand", 15)) }),
				shown(2, "t-2", { sport: "strength", sets: [hold("plank", 60), hold("plank", 45)] }),
			],
			undefined,
			deps,
		);
		expect(lines).toContain("   handstand 10 × 15 s");
		expect(lines).toContain("   plank 60, 45 s");
	});

	it("with no reply, no line has the marker", () => {
		const lines = trainingLines([shown(1, "t-1")], undefined, deps);
		expect(lines.some((line) => line.includes(REPLIED_MARK))).toBe(false);
	});
});
