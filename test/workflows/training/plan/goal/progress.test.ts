import { describe, expect, it } from "vitest";
import { goalFacts } from "../../../../../src/workflows/training/plan/goal/progress.ts";

const SENT = "2026-12-16T08:00:00.000Z";
const GOAL = { race: "half marathon", distanceKm: 21.0975, seconds: 6300, day: "2027-04-12" };

describe("goalFacts: the progress of a run against the goal, in code", () => {
	it("the weeks to go, the goal pace, this run's pace against it, and the longest run's share of the race", () => {
		expect(goalFacts(GOAL, { sentAt: SENT, zone: "UTC", run: { distanceKm: 10, seconds: 3300 }, longestKm: 10 })).toEqual([
			"Goal: half marathon, 16 weeks to go.",
			"Goal pace 4:59 /km (1:45:00 for 21.1 km).",
			"This run 5:30 /km, 31 s per km slower than your goal pace.",
			"Longest run in the last 28 days: 10.0 km, 47% of the half marathon (21.1 km).",
		]);
	});

	it("a run at the goal pace is the same as it, and a goal with no day has no weeks line", () => {
		expect(goalFacts({ race: "10k", distanceKm: 10, seconds: 2400 }, { sentAt: SENT, zone: "UTC", run: { distanceKm: 10, seconds: 2400 } })).toEqual([
			"Goal pace 4:00 /km (40:00 for 10.0 km).",
			"This run 4:00 /km, the same as your goal pace.",
		]);
	});

	it("without a run or a longest run, only the weeks are given", () => {
		expect(goalFacts(GOAL, { sentAt: SENT, zone: "UTC" })).toEqual([
			"Goal: half marathon, 16 weeks to go.",
			"Goal pace 4:59 /km (1:45:00 for 21.1 km).",
		]);
	});
});

describe("goalFacts: the parts a goal may not have", () => {
	it("a goal with no time has no pace lines, only its weeks", () => {
		expect(goalFacts({ race: "10k", distanceKm: 10, day: "2027-04-12" }, { sentAt: SENT, zone: "UTC", run: { distanceKm: 10, seconds: 3300 } })).toEqual([
			"Goal: 10k, 16 weeks to go.",
		]);
	});

	it("a run faster than the goal pace says faster", () => {
		expect(goalFacts(GOAL, { sentAt: SENT, zone: "UTC", run: { distanceKm: 10, seconds: 2900 } })).toContain("This run 4:50 /km, 9 s per km faster than your goal pace.");
	});
});
