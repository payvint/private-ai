import { describe, expect, it } from "vitest";
import { CONFIG } from "../../../../../src/config.ts";
import { durationText, goalBody, goalLine, weeksTo } from "../../../../../src/workflows/training/plan/goal/format.ts";

const SENT = "2026-12-16T08:00:00.000Z";

describe("the goal's text", () => {
	it("names the race, its distance, the time and the day", () => {
		expect(goalBody({ race: "half marathon", distanceKm: 21.0975, seconds: 6300, day: "2027-04-12" })).toBe("half marathon (21.1 km) in 1:45:00 on 12 April 2027");
	});

	it("leaves out a time and a day that are not there", () => {
		expect(goalBody({ race: "half marathon", distanceKm: 21.0975 })).toBe("half marathon (21.1 km)");
	});

	it("a race name with a number in it is the name, without its distance again", () => {
		expect(goalBody({ race: "10 km", distanceKm: 10 })).toBe("10 km");
	});

	it("weeks to go are whole weeks from the message's day to the goal's day", () => {
		expect(weeksTo("2027-04-12", SENT, "UTC")).toBe(16);
	});

	it("the goal line says the weeks from now, and says less than a week when there are fewer", () => {
		const goal = { race: "half marathon", distanceKm: 21.0975, seconds: 6300, day: "2027-04-12" };
		expect(goalLine(goal, SENT, "UTC")).toBe("Your goal: half marathon (21.1 km) in 1:45:00 on 12 April 2027, 16 weeks from now.");
		expect(goalLine({ ...goal, day: "2026-12-20" }, SENT, "UTC")).toBe("Your goal: half marathon (21.1 km) in 1:45:00 on 20 December 2026, less than a week from now.");
	});

	it("a goal with no day has no weeks in its line", () => {
		expect(goalLine({ race: "10k", distanceKm: 10 }, SENT, "UTC")).toBe("Your goal: 10k.");
	});

	it("a duration of an hour or more is hours and minutes, else minutes and seconds", () => {
		expect(durationText(6300)).toBe("1 h 45 min");
		expect(durationText(105)).toBe("1 min 45 s");
	});

	it("the texts come from config", () => {
		expect(CONFIG.training.texts.goalStoredLine).toContain("{body}");
	});
});

describe("the weeks of a goal, at the edges", () => {
	it("one week ahead is one week, and a goal under a week away is less than a week", () => {
		const goal = { race: "10k", distanceKm: 10, day: "2026-12-23" };
		expect(goalLine(goal, SENT, "UTC")).toBe("Your goal: 10k on 23 December 2026, 1 week from now.");
		expect(goalLine({ ...goal, day: "2026-12-22" }, SENT, "UTC")).toBe("Your goal: 10k on 22 December 2026, less than a week from now.");
	});
});
