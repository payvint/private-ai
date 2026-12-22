import { describe, expect, it } from "vitest";
import { cardioFacts, similarCardioOf, type StrengthSession, strengthFacts, strengthSessionsOf } from "../../../../src/workflows/training/log/compare.ts";
import type { CurrentTraining } from "../../../../src/store/trainings.ts";

const NOW = Date.parse("2026-12-15T08:00:00.000Z");
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW - days * DAY).toISOString();

/** A run done `days` days before now (negative: after), with the values the test gives. */
function run(id: number, days: number, values: Partial<CurrentTraining> = {}): CurrentTraining {
	return { id, task: `task-${id}`, at: at(days), sport: "run", distanceKm: 10, seconds: 3450, hr: 148, words: "", sets: [], ...values };
}

/** The training being evaluated: a 10 km run in 55:00 with a heart rate of 142, done now. */
const CURRENT = run(100, 0, { task: "task-now", seconds: 3300, hr: 142 });

describe("similarCardioOf: the edges of each rule", () => {
	it("a session with this one's id is left out even when its time is earlier", () => {
		expect(similarCardioOf(CURRENT, [{ ...CURRENT, at: at(1) }])).toEqual([]);
	});

	it("a session at exactly this one's time, with another id, is not before it", () => {
		expect(similarCardioOf(CURRENT, [run(60, 0)])).toEqual([]);
	});

	it("a session exactly 90 days back is in", () => {
		expect(similarCardioOf(CURRENT, [run(90, 90)]).map((item) => item.id)).toEqual([90]);
	});

	it("with no distance on this one, any distance of the sport is similar; a session with no distance is not, when this one has one", () => {
		const noDistance = { ...CURRENT, distanceKm: undefined };
		expect(similarCardioOf(noDistance, [run(1, 1, { distanceKm: 40 })]).map((item) => item.id)).toEqual([1]);
		expect(similarCardioOf(CURRENT, [run(2, 2, { distanceKm: undefined })])).toEqual([]);
	});

	it("the distance band is inclusive: 30 % of 5 km is 1.5 km, in; 1.6 km is out", () => {
		const five = { ...CURRENT, distanceKm: 5 };
		expect(similarCardioOf(five, [run(1, 1, { distanceKm: 6.5 })]).map((item) => item.id)).toEqual([1]);
		expect(similarCardioOf(five, [run(2, 2, { distanceKm: 6.6 })])).toEqual([]);
	});

	it("the newest come first whatever the order given, and a tie in time goes to the higher id", () => {
		const trainings = [run(3, 2), run(1, 1), run(9, 2)];
		expect(similarCardioOf(CURRENT, trainings).map((item) => item.id)).toEqual([1, 9, 3]);
	});
});

describe("cardioFacts: what each comparison needs", () => {
	it("a session with no distance is left out of the usual distance and pace, and no heart rate is left out of the usual one", () => {
		const similar = [run(1, 1, { seconds: 3300 }), run(2, 2, { distanceKm: undefined, seconds: 9999, hr: undefined })];
		expect(cardioFacts(CURRENT, similar)).toEqual([
			"distance 10.0 km, about your usual 10.0 km over the last 2 runs.",
			"pace 5:30 /km, about your usual 5:30 over the last 2 runs.",
			"HR 142, 6 lower than your usual 148 over the last 2 runs.",
		]);
	});

	it("this session with no distance has no distance or pace line", () => {
		const similar = [run(1, 1), run(2, 2)];
		const lines = cardioFacts({ ...CURRENT, distanceKm: undefined }, similar);
		expect(lines.some((line) => line.startsWith("distance") || line.startsWith("pace"))).toBe(false);
		expect(lines).toEqual(["HR 142, 6 lower than your usual 148 over the last 2 runs."]);
	});

	it("this session with no time has no pace line", () => {
		const lines = cardioFacts({ ...CURRENT, seconds: undefined }, [run(1, 1), run(2, 2)]);
		expect(lines.some((line) => line.startsWith("pace"))).toBe(false);
	});

	it("a longer distance than usual says more, with its difference to one decimal", () => {
		expect(cardioFacts({ ...CURRENT, distanceKm: 12 }, [run(1, 1), run(2, 2)])[0]).toBe("distance 12.0 km, 2.0 km more than your usual 10.0 km over the last 2 runs.");
	});

	it("a pace exactly the usual says about, and so does a heart rate exactly the usual", () => {
		const same = { ...CURRENT, seconds: 3450, hr: 148 };
		expect(cardioFacts(same, [run(1, 1), run(2, 2)])).toEqual([
			"distance 10.0 km, about your usual 10.0 km over the last 2 runs.",
			"pace 5:45 /km, about your usual 5:45 over the last 2 runs.",
			"HR 148, about your usual 148 over the last 2 runs.",
		]);
	});

	it("this session with no heart rate has no heart rate line", () => {
		expect(cardioFacts({ ...CURRENT, hr: undefined }, [run(1, 1), run(2, 2)]).some((line) => line.startsWith("HR"))).toBe(false);
	});
});

describe("strengthSessionsOf: the edges of each rule", () => {
	const sessions = (list: StrengthSession[]) => strengthSessionsOf({ task: "task-now", at: at(0) }, list).map((item) => item.task);

	it("a session of this task is left out even when it is earlier", () => {
		expect(sessions([{ task: "task-now", at: at(2), reps: 30 }])).toEqual([]);
	});

	it("a session at exactly this one's time is not before it, and one exactly 90 days back is in", () => {
		expect(sessions([{ task: "same-time", at: at(0), reps: 30 }])).toEqual([]);
		expect(sessions([{ task: "old-90", at: at(90), reps: 30 }])).toEqual(["old-90"]);
	});

	it("the newest come first whatever the order given", () => {
		expect(sessions([{ task: "old-3", at: at(3), reps: 30 }, { task: "old-1", at: at(1), reps: 30 }])).toEqual(["old-1", "old-3"]);
	});
});

describe("strengthFacts: the edges of each rule", () => {
	const usual = (reps: number, kg?: number): StrengthSession[] => [1, 2, 3, 4, 5].map((days) => ({ task: `s${days}`, at: at(days), reps, ...(kg === undefined ? {} : { kg }) }));

	it("two earlier sessions are a comparison: the minimum is two", () => {
		expect(strengthFacts("pull ups", [{ exercise: "pull ups", reps: 30 }], usual(30).slice(0, 2))).toEqual([
			"pull ups 30 reps, about your usual 30 over the last 2 sessions.",
		]);
	});

	it("a set with no reps has no reps line; sets with some reps still do", () => {
		expect(strengthFacts("plank", [{ exercise: "plank", seconds: 60 }], usual(30))).toEqual([]);
		expect(strengthFacts("pull ups", [{ exercise: "pull ups", reps: 5 }, { exercise: "pull ups", seconds: 30 }], usual(30))).toEqual([
			"pull ups 5 reps, 25 less than your usual 30 over the last 5 sessions.",
		]);
	});

	it("fewer reps than usual says less", () => {
		expect(strengthFacts("pull ups", [{ exercise: "pull ups", reps: 20 }], usual(30))).toEqual([
			"pull ups 20 reps, 10 less than your usual 30 over the last 5 sessions.",
		]);
	});

	it("the top load is the heaviest set", () => {
		const sets = [
			{ exercise: "bench press", reps: 5, kg: 50 },
			{ exercise: "bench press", reps: 5, kg: 60 },
		];
		expect(strengthFacts("bench press", sets, usual(10, 57.5))).toContain("bench press top load 60 kg, 2.5 kg more than your usual 57.5 kg over the last 5 sessions.");
	});

	it("a set with no load has no load line, and an earlier session with no load is not in the usual load", () => {
		expect(strengthFacts("pull ups", [{ exercise: "pull ups", reps: 10 }], usual(10, 20))).toEqual(["pull ups 10 reps, about your usual 10 over the last 5 sessions."]);
		const mixed: StrengthSession[] = [
			{ task: "a", at: at(1), reps: 10, kg: 50 },
			{ task: "b", at: at(2), reps: 10 },
		];
		expect(strengthFacts("squats", [{ exercise: "squats", reps: 10, kg: 60 }], mixed)).toContain("squats top load 60 kg, 10 kg more than your usual 50 kg over the last 2 sessions.");
	});

	it("no earlier session with a load gives no load line", () => {
		expect(strengthFacts("squats", [{ exercise: "squats", reps: 10, kg: 60 }], usual(10))).toEqual(["squats 10 reps, about your usual 10 over the last 5 sessions."]);
	});
});

describe("cardioFacts and strengthSessionsOf: the sessions with a value missing", () => {
	it("a shorter distance than usual says less", () => {
		expect(cardioFacts({ ...CURRENT, distanceKm: 8 }, [run(1, 1), run(2, 2)])[0]).toBe("distance 8.0 km, 2.0 km less than your usual 10.0 km over the last 2 runs.");
	});

	it("when no similar session has a distance, there is no distance line", () => {
		const lines = cardioFacts(CURRENT, [run(1, 1, { distanceKm: undefined }), run(2, 2, { distanceKm: undefined })]);
		expect(lines.some((line) => line.startsWith("distance"))).toBe(false);
	});

	it("a session with no time is left out of the usual pace, and when none has a time there is no pace line", () => {
		expect(cardioFacts(CURRENT, [run(1, 1), run(2, 2, { seconds: undefined })])).toContain("pace 5:30 /km, 15 s per km faster than your usual 5:45 over the last 2 runs.");
		expect(cardioFacts(CURRENT, [run(1, 1, { seconds: undefined }), run(2, 2, { seconds: undefined })]).some((line) => line.startsWith("pace"))).toBe(false);
	});

	it("when no similar session has a heart rate, there is no heart rate line", () => {
		expect(cardioFacts(CURRENT, [run(1, 1, { hr: undefined }), run(2, 2, { hr: undefined })]).some((line) => line.startsWith("HR"))).toBe(false);
	});

	it("a session more than 90 days back is left out of the earlier sessions even when it is the only one", () => {
		expect(strengthSessionsOf({ task: "task-now", at: at(0) }, [{ task: "too-old", at: at(91), reps: 30 }])).toEqual([]);
	});
});
