import { describe, expect, it } from "vitest";
import { cardioFacts, type StrengthSession, similarCardioOf, strengthFacts, strengthSessionsOf } from "../../../../src/workflows/training/log/compare.ts";
import type { CurrentTraining } from "../../../../src/store/trainings.ts";

const NOW = Date.parse("2026-12-15T08:00:00.000Z");
const DAY = 86_400_000;

/** A run (or another sport) done `days` days before now, with the values the test gives. */
function session(id: number, days: number, values: Partial<CurrentTraining> = {}): CurrentTraining {
	return {
		id,
		task: `task-${id}`,
		at: new Date(NOW - days * DAY).toISOString(),
		sport: "run",
		distanceKm: 10,
		seconds: 3450,
		hr: 148,
		words: "",
		sets: [],
		...values,
	};
}

/** The training being evaluated: a 10 km run in 55:00 with a heart rate of 142, done now. */
const CURRENT = session(100, 0, { seconds: 3300, hr: 142, task: "task-now" });

/** Five similar runs in the last five days, all 10 km in 57:30 (5:45 /km) with a heart rate of 148. */
const FIVE = [1, 2, 3, 4, 5].map((days) => session(days, days, { seconds: 3450 }));

describe("similarCardioOf: the last five runs of the same sport and distance, before this one, within 90 days", () => {
	it("the five newest same-sport sessions before this one, newest first", () => {
		const trainings = [...[1, 2, 3, 4, 5, 6, 7].map((days) => session(days, days))];
		expect(similarCardioOf(CURRENT, trainings).map((item) => item.id)).toEqual([1, 2, 3, 4, 5]);
	});

	it("another sport is not similar, and neither is a session after this one or this one itself", () => {
		const trainings = [session(50, 1, { sport: "ride" }), session(60, -1), CURRENT, session(70, 2)];
		expect(similarCardioOf(CURRENT, trainings).map((item) => item.id)).toEqual([70]);
	});

	it("a distance more than 30 % above or below this one is not similar; 25 % is", () => {
		const trainings = [session(71, 1, { distanceKm: 13.5 }), session(72, 2, { distanceKm: 12.5 }), session(73, 3, { distanceKm: 6.9 }), session(74, 4, { distanceKm: 7.5 })];
		expect(similarCardioOf(CURRENT, trainings).map((item) => item.id)).toEqual([72, 74]);
	});

	it("sessions older than 90 days are left out, and 89 days is in", () => {
		const trainings = [session(80, 91), session(81, 89)];
		expect(similarCardioOf(CURRENT, trainings).map((item) => item.id)).toEqual([81]);
	});
});

describe("cardioFacts: this session against the median of the similar ones, with the numbers code computes", () => {
	it("pace, distance and heart rate against the usual, with the sessions counted", () => {
		const seconds = [3420, 3450, 3480, 3450, 3450];
		const similar = FIVE.map((item, index) => ({ ...item, seconds: seconds[index] ?? 3450, hr: 148 }));
		expect(cardioFacts(CURRENT, similar)).toEqual([
			"distance 10.0 km, about your usual 10.0 km over the last 5 runs.",
			"pace 5:30 /km, 15 s per km faster than your usual 5:45 over the last 5 runs.",
			"HR 142, 6 lower than your usual 148 over the last 5 runs.",
		]);
	});

	it("a session that is slower and with a higher heart rate says so", () => {
		const similar = [session(1, 1, { seconds: 3000, hr: 130 }), session(2, 2, { seconds: 3000, hr: 130 })];
		const facts = cardioFacts({ ...CURRENT, seconds: 3300, hr: 140 }, similar);
		expect(facts).toContain("pace 5:30 /km, 30 s per km slower than your usual 5:00 over the last 2 runs.");
		expect(facts).toContain("HR 140, 10 higher than your usual 130 over the last 2 runs.");
	});

	it("one similar session is one of your first: a fact, with no comparison", () => {
		expect(cardioFacts(CURRENT, [FIVE[0]!])).toEqual(["This is one of your first runs, so there is nothing to compare it with yet."]);
	});

	it("no similar session gives no facts", () => {
		expect(cardioFacts(CURRENT, [])).toEqual([]);
	});

	it("a ride has no pace line, since its speed is not compared", () => {
		const ride = { ...CURRENT, sport: "ride", distanceKm: 40, seconds: 5400, hr: undefined };
		const similar = [session(1, 1, { sport: "ride", distanceKm: 40, seconds: 5000 }), session(2, 2, { sport: "ride", distanceKm: 40, seconds: 5000 })];
		expect(cardioFacts(ride, similar).some((fact) => fact.startsWith("pace"))).toBe(false);
	});
});

describe("strengthSessionsOf: the earlier sessions of an exercise: not this task, not later, within 90 days, five newest", () => {
	const at = (days: number) => new Date(NOW - days * DAY).toISOString();
	const sessions: StrengthSession[] = [
		{ task: "old-1", at: at(1), reps: 30, kg: 55 },
		{ task: "task-now", at: at(0), reps: 99 },
		{ task: "later", at: at(-1), reps: 40 },
		{ task: "too-old", at: at(91), reps: 30 },
		{ task: "old-2", at: at(2), reps: 28 },
		{ task: "old-3", at: at(3), reps: 30 },
		{ task: "old-4", at: at(4), reps: 30 },
		{ task: "old-5", at: at(5), reps: 30 },
		{ task: "old-6", at: at(6), reps: 30 },
	];

	it("the five newest, newest first, of the others", () => {
		expect(strengthSessionsOf({ task: "task-now", at: at(0) }, sessions).map((item) => item.task)).toEqual(["old-1", "old-2", "old-3", "old-4", "old-5"]);
	});
});

describe("strengthFacts: an exercise's reps and top load against the usual of its sessions", () => {
	const usual = (reps: number, kg?: number): StrengthSession[] => [1, 2, 3, 4, 5].map((days) => ({ task: `s${days}`, at: new Date(NOW - days * DAY).toISOString(), reps, ...(kg === undefined ? {} : { kg }) }));

	it("reps more than usual, with the reps added up over the sets", () => {
		const sets = [{ exercise: "pull ups", reps: 12 }, { exercise: "pull ups", reps: 12 }, { exercise: "pull ups", reps: 12 }];
		expect(strengthFacts("pull ups", sets, usual(30))).toEqual(["pull ups 36 reps, 6 more than your usual 30 over the last 5 sessions."]);
	});

	it("reps the same as usual say about; a load and its reps both compare", () => {
		const sets = [{ exercise: "bench press", reps: 5, kg: 60 }];
		expect(strengthFacts("bench press", sets, usual(5, 57.5))).toEqual([
			"bench press 5 reps, about your usual 5 over the last 5 sessions.",
			"bench press top load 60 kg, 2.5 kg more than your usual 57.5 kg over the last 5 sessions.",
		]);
	});

	it("a load less than usual says less, and the same load says about", () => {
		expect(strengthFacts("squats", [{ exercise: "squats", reps: 5, kg: 50 }], usual(5, 60))).toContain("squats top load 50 kg, 10 kg less than your usual 60 kg over the last 5 sessions.");
		expect(strengthFacts("squats", [{ exercise: "squats", reps: 5, kg: 60 }], usual(5, 60))).toContain("squats top load 60 kg, about your usual 60 kg over the last 5 sessions.");
	});

	it("one earlier session is one of your first sessions of the exercise", () => {
		expect(strengthFacts("pull ups", [{ exercise: "pull ups", reps: 10 }], usual(30).slice(0, 1))).toEqual([
			"This is one of your first sessions of pull ups, so there is nothing to compare it with yet.",
		]);
	});

	it("no earlier session gives no facts", () => {
		expect(strengthFacts("pull ups", [{ exercise: "pull ups", reps: 10 }], [])).toEqual([]);
	});
});
