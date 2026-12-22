import { describe, expect, it } from "vitest";
import { checkGoal, type GoalFields } from "../../../../../src/workflows/training/plan/goal/check.ts";

const SENT = "2026-12-15T08:00:00.000Z";
const UTC = "UTC";

/** The model's fields, with the quote the test gives. */
function fields(overrides: Partial<GoalFields>): GoalFields {
	return { quote: "", sure: true, ...overrides };
}

describe("checkGoal: the goal the model read, checked in code", () => {
	it("a race, a time and a day in the words are a goal: 1:45 is 1 h 45 min, the reading in the pace range", () => {
		const words = "half marathon in 1:45 on 12 April";
		const reading = fields({ race: "half marathon", time: "1:45", day: "12 April", quote: "half marathon in 1:45 on 12 April" });
		expect(checkGoal(reading, words, SENT, UTC)).toEqual({
			do: "store",
			goal: { race: "half marathon", distanceKm: 21.0975, seconds: 6300, day: "2027-04-12" },
		});
	});

	it("a race name is read by the config's distance, the longest name first, so a half marathon is not a marathon", () => {
		expect(checkGoal(fields({ race: "marathon", quote: "marathon" }), "marathon", SENT, UTC)).toEqual({
			do: "store",
			goal: { race: "marathon", distanceKm: 42.195 },
		});
		expect(checkGoal(fields({ race: "10k", time: "45:00", quote: "10k in 45:00" }), "10k in 45:00", SENT, UTC)).toEqual({
			do: "store",
			goal: { race: "10k", distanceKm: 10, seconds: 2700 },
		});
	});

	it("a written distance with a unit is the distance, and its race is the distance as written", () => {
		expect(checkGoal(fields({ distance: 21, distanceUnit: "km", time: "1:45", quote: "21 km in 1:45" }), "21 km in 1:45", SENT, UTC)).toEqual({
			do: "store",
			goal: { race: "21 km", distanceKm: 21, seconds: 6300 },
		});
		const miles = checkGoal(fields({ distance: 13.1, distanceUnit: "miles", quote: "13.1 miles" }), "13.1 miles", SENT, UTC);
		expect(miles.do === "store" ? miles.goal.distanceKm : 0).toBeCloseTo(21.08, 2);
	});

	it("a time with both readings out of the pace range asks which, with the two readings as the choices", () => {
		const reading = fields({ race: "5k", time: "1:45", quote: "5k in 1:45" });
		expect(checkGoal(reading, "5k in 1:45", SENT, UTC)).toEqual({
			do: "ask",
			ask: "time",
			goal: { race: "5k", distanceKm: 5 },
			options: [6300, 105],
		});
	});

	it("the pace range's edges are in: 10 km in 25:00 is 150 s/km, and in 2:00 is 720 s/km", () => {
		expect(checkGoal(fields({ race: "10k", time: "25:00", quote: "10k 25:00" }), "10k 25:00", SENT, UTC)).toEqual({
			do: "store",
			goal: { race: "10k", distanceKm: 10, seconds: 1500 },
		});
		expect(checkGoal(fields({ race: "10k", time: "2:00", quote: "10k 2:00" }), "10k 2:00", SENT, UTC)).toEqual({
			do: "store",
			goal: { race: "10k", distanceKm: 10, seconds: 7200 },
		});
	});

	it("a time that is not a time is none: bad_time", () => {
		expect(checkGoal(fields({ race: "10k", time: "soon", quote: "10k soon" }), "10k soon", SENT, UTC)).toEqual({ do: "none", why: "bad_time" });
	});

	it("an unsure goal asks first, with the goal it would set", () => {
		const reading = fields({ race: "half marathon", time: "1:45", day: "12 April", sure: false, quote: "half marathon in 1:45 on 12 April" });
		expect(checkGoal(reading, "half marathon in 1:45 on 12 April", SENT, UTC)).toEqual({
			do: "ask",
			ask: "sure",
			goal: { race: "half marathon", distanceKm: 21.0975, seconds: 6300, day: "2027-04-12" },
		});
	});

	it("a goal with no time and no day is fine: it is stored without them", () => {
		expect(checkGoal(fields({ race: "half marathon", quote: "half marathon" }), "half marathon", SENT, UTC)).toEqual({
			do: "store",
			goal: { race: "half marathon", distanceKm: 21.0975 },
		});
	});

	it("a day that is today, past, unreadable or too far ahead is none: bad_day", () => {
		for (const day of ["today", "yesterday", "a while", "12 April 2030"]) {
			const words = `10k on ${day}`;
			expect(checkGoal(fields({ race: "10k", day, quote: words }), words, SENT, UTC)).toEqual({ do: "none", why: "bad_day" });
		}
	});

	it("a quote that is not in the words, or a number that is not, is none", () => {
		expect(checkGoal(fields({ race: "10k", quote: "a 10k race" }), "10k in 45 min", SENT, UTC)).toEqual({ do: "none", why: "quote_not_yours" });
		expect(checkGoal(fields({ race: "10k", time: "1:50", quote: "10k in 1:45" }), "10k in 1:45", SENT, UTC)).toEqual({ do: "none", why: "number_not_yours" });
	});

	it("no race and no written distance is none: no_race", () => {
		expect(checkGoal(fields({ quote: "a run" }), "a run", SENT, UTC)).toEqual({ do: "none", why: "no_race" });
	});

	it("no reading is none; no words at all is show", () => {
		expect(checkGoal(undefined, "10k", SENT, UTC)).toEqual({ do: "none", why: "no_reading" });
		expect(checkGoal(null, "", SENT, UTC)).toEqual({ do: "show" });
	});
});
