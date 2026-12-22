import { describe, expect, it } from "vitest";
import { checkGoal, type GoalFields } from "../../../../../src/workflows/training/plan/goal/check.ts";

const SENT = "2026-12-15T08:00:00.000Z";
const UTC = "UTC";

const fields = (overrides: Partial<GoalFields>): GoalFields => ({ quote: "", sure: true, ...overrides });

describe("checkGoal: the edges of each rule", () => {
	it("a time with spaces around it is read as the time, so 1:45 is still two readings", () => {
		expect(checkGoal(fields({ race: "5k", time: " 1:45 ", quote: "5k in 1:45" }), "5k in 1:45", SENT, UTC)).toMatchObject({ do: "ask", ask: "time" });
	});

	it("a time written as hours and minutes, without a colon, is one reading", () => {
		expect(checkGoal(fields({ race: "half marathon", time: "1h45", quote: "half marathon in 1h45" }), "half marathon in 1h45", SENT, UTC)).toEqual({
			do: "store",
			goal: { race: "half marathon", distanceKm: 21.0975, seconds: 6300 },
		});
	});

	it("the quote is compared without the extra spaces around it and without capitals", () => {
		expect(checkGoal(fields({ race: "half marathon", time: "1:45", quote: "  half marathon in 1:45  " }), "Half  Marathon in 1:45", SENT, UTC)).toEqual({
			do: "store",
			goal: { race: "half marathon", distanceKm: 21.0975, seconds: 6300 },
		});
	});

	it("the race is the one your words name, not the model's name for it", () => {
		expect(checkGoal(fields({ race: "marathon", time: "1:45", quote: "half marathon in 1:45" }), "half marathon in 1:45", SENT, UTC)).toMatchObject({
			do: "store",
			goal: { race: "half marathon", distanceKm: 21.0975 },
		});
	});

	it("a written distance needs its unit: a distance with no unit, or a unit code does not know, is not the race", () => {
		expect(checkGoal(fields({ race: "10k", distance: 21, quote: "10k" }), "10k, 21", SENT, UTC)).toEqual({ do: "store", goal: { race: "10k", distanceKm: 10 } });
		expect(checkGoal(fields({ race: "10k", distance: 21, distanceUnit: "furlongs", quote: "10k" }), "10k, 21 furlongs", SENT, UTC)).toEqual({
			do: "store",
			goal: { race: "10k", distanceKm: 10 },
		});
	});

	it("a distance number that is not in your words is none", () => {
		expect(checkGoal(fields({ distance: 30, distanceUnit: "km", quote: "21 km" }), "21 km", SENT, UTC)).toEqual({ do: "none", why: "number_not_yours" });
	});

	it("a day number that is not in your words is none", () => {
		expect(checkGoal(fields({ race: "10k", day: "12 April", quote: "10k on 13 April" }), "10k on 13 April", SENT, UTC)).toEqual({ do: "none", why: "number_not_yours" });
	});
});

describe("checkGoal: a distance unit with no distance is not a distance", () => {
	it("a unit the model gave with no distance leaves the race name in charge", () => {
		expect(checkGoal(fields({ race: "10k", distanceUnit: "km", quote: "10k" }), "10k", SENT, UTC)).toEqual({ do: "store", goal: { race: "10k", distanceKm: 10 } });
	});
});
