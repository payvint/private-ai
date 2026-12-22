import { describe, expect, it } from "vitest";
import { cardioFacts, type StrengthSession, strengthFacts } from "../../../../src/workflows/training/log/compare.ts";
import type { CurrentTraining } from "../../../../src/store/trainings.ts";

const NOW = Date.parse("2026-12-15T08:00:00.000Z");
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW - days * DAY).toISOString();

/** A session of a sport, done the given days back. */
const session = (id: number, days: number, values: Partial<CurrentTraining>): CurrentTraining => ({ id, task: `t${id}`, at: at(days), sport: "swim", words: "", sets: [], ...values });

describe("swims: pace per 100 m", () => {
	it("a swim's pace is compared per 100 m against its similar swims", () => {
		const current = session(100, 0, { distanceKm: 1.5, seconds: 1920 });
		const similar = [session(1, 1, { distanceKm: 1.5, seconds: 2100 }), session(2, 2, { distanceKm: 1.5, seconds: 2100 })];
		const lines = cardioFacts(current, similar);
		expect(lines).toContain("pace 2:08 /100 m, 12 s per 100 m faster than your usual 2:20 over the last 2 swims.");
	});

	it("a swim with no distance has no pace line", () => {
		const current = session(100, 0, { distanceKm: undefined, seconds: 1920 });
		const similar = [session(1, 1, { distanceKm: undefined, seconds: 2100 }), session(2, 2, { distanceKm: undefined, seconds: 2100 })];
		expect(cardioFacts(current, similar).some((line) => line.includes("/100 m"))).toBe(false);
	});

	it("a run keeps its pace per km, and gets no per-100 m line", () => {
		const current = session(100, 0, { sport: "run", distanceKm: 10, seconds: 3300 });
		const similar = [session(1, 1, { sport: "run", distanceKm: 10, seconds: 3450 }), session(2, 2, { sport: "run", distanceKm: 10, seconds: 3450 })];
		const lines = cardioFacts(current, similar);
		expect(lines.some((line) => line.includes("/km"))).toBe(true);
		expect(lines.some((line) => line.includes("/100 m"))).toBe(false);
	});
});

describe("rides: speed in km/h", () => {
	it("a ride's speed is compared to one decimal against its similar rides", () => {
		const current = session(100, 0, { sport: "ride", distanceKm: 40, seconds: 5400 });
		const similar = [session(1, 1, { sport: "ride", distanceKm: 40, seconds: 6000 }), session(2, 2, { sport: "ride", distanceKm: 40, seconds: 6000 })];
		expect(cardioFacts(current, similar)).toContain("speed 26.7 km/h, 2.7 km/h more than your usual 24.0 km/h over the last 2 rides.");
	});

	it("a ride with no time has no speed line", () => {
		const current = session(100, 0, { sport: "ride", distanceKm: 40, seconds: undefined });
		const similar = [session(1, 1, { sport: "ride", distanceKm: 40, seconds: 6000 }), session(2, 2, { sport: "ride", distanceKm: 40, seconds: 6000 })];
		expect(cardioFacts(current, similar).some((line) => line.includes("km/h"))).toBe(false);
	});
});

describe("holds: the total seconds of an exercise, against its usual", () => {
	const hold = (task: string, days: number, seconds?: number, reps?: number): StrengthSession => ({
		task,
		at: at(days),
		reps: reps ?? 0,
		...(seconds === undefined ? {} : { seconds }),
	});

	it("a hold is compared with the usual total seconds of its sessions", () => {
		const current = [{ exercise: "plank", seconds: 85 }, { exercise: "plank", seconds: 85 }];
		const sessions = [hold("a", 1, 150), hold("b", 2, 140), hold("c", 3, 160)];
		expect(strengthFacts("plank", current, sessions)).toEqual(["plank 170 s held, 20 s more than your usual 150 s over the last 3 sessions."]);
	});

	it("a hold with fewer sessions than the minimum gets only the one-of-your-first line", () => {
		const facts = strengthFacts("plank", [{ exercise: "plank", seconds: 60 }], [hold("a", 1, 150)]);
		expect(facts).toHaveLength(1);
		expect(facts[0]).toContain("one of your first");
		expect(facts[0]).not.toContain(" s held");
	});

	it("an exercise with both reps and holds gets a reps line and a hold line", () => {
		const current = [{ exercise: "pull ups", reps: 30 }, { exercise: "pull ups", seconds: 170 }];
		const sessions = [hold("a", 1, 150, 30), hold("b", 2, 150, 30), hold("c", 3, 150, 30)];
		const facts = strengthFacts("pull ups", current, sessions);
		expect(facts).toHaveLength(2);
		expect(facts[0]).toContain("pull ups 30 reps");
		expect(facts[1]).toContain("170 s held, 20 s more than your usual 150 s");
	});

	it("when the earlier sessions have no holds, there is no hold line", () => {
		const sessions = [hold("a", 1, undefined, 10), hold("b", 2, undefined, 10), hold("c", 3, undefined, 10)];
		const facts = strengthFacts("plank", [{ exercise: "plank", seconds: 60 }], sessions);
		expect(facts.some((fact) => fact.includes(" s held"))).toBe(false);
	});

	it("a hold the same as the usual says about", () => {
		const current = [{ exercise: "plank", seconds: 150 }];
		const sessions = [hold("a", 1, 150), hold("b", 2, 150)];
		expect(strengthFacts("plank", current, sessions)).toEqual(["plank 150 s held, about your usual 150 s over the last 2 sessions."]);
	});
});

describe("swims and rides: the other branches", () => {
	it("a swim at the usual pace says about, and a slower swim says slower", () => {
		const similar = [session(1, 1, { distanceKm: 1.5, seconds: 1920 }), session(2, 2, { distanceKm: 1.5, seconds: 1920 })];
		expect(cardioFacts(session(100, 0, { distanceKm: 1.5, seconds: 1920 }), similar)).toContain("pace 2:08 /100 m, about your usual 2:08 over the last 2 swims.");
		expect(cardioFacts(session(100, 0, { distanceKm: 1.5, seconds: 2100 }), similar)).toContain("pace 2:20 /100 m, 12 s per 100 m slower than your usual 2:08 over the last 2 swims.");
	});

	it("a similar swim with no time or no distance is left out of the usual pace", () => {
		const similar = [session(1, 1, { distanceKm: 1.5, seconds: 2100 }), session(2, 2, { distanceKm: 1.5, seconds: undefined }), session(3, 3, { distanceKm: undefined, seconds: 1920 })];
		expect(cardioFacts(session(100, 0, { distanceKm: 1.5, seconds: 1920 }), similar)).toContain("pace 2:08 /100 m, 12 s per 100 m faster than your usual 2:20 over the last 3 swims.");
	});

	it("a swim with no distance or no time has no pace line, even when the similar swims have them", () => {
		const similar = [session(1, 1, { distanceKm: 1.5, seconds: 2100 }), session(2, 2, { distanceKm: 1.5, seconds: 2100 })];
		expect(cardioFacts(session(100, 0, { distanceKm: undefined, seconds: 1920 }), similar).some((line) => line.includes("/100 m"))).toBe(false);
		expect(cardioFacts(session(100, 0, { distanceKm: 1.5, seconds: undefined }), similar).some((line) => line.includes("/100 m"))).toBe(false);
	});

	it("a ride at the usual speed says about, and a slower ride says less", () => {
		const similar = [session(1, 1, { sport: "ride", distanceKm: 40, seconds: 6000 }), session(2, 2, { sport: "ride", distanceKm: 40, seconds: 6000 })];
		expect(cardioFacts(session(100, 0, { sport: "ride", distanceKm: 40, seconds: 6000 }), similar)).toContain("speed 24.0 km/h, about your usual 24.0 km/h over the last 2 rides.");
		const faster = [session(1, 1, { sport: "ride", distanceKm: 40, seconds: 5400 }), session(2, 2, { sport: "ride", distanceKm: 40, seconds: 5400 })];
		expect(cardioFacts(session(100, 0, { sport: "ride", distanceKm: 40, seconds: 6000 }), faster)).toContain("speed 24.0 km/h, 2.7 km/h less than your usual 26.7 km/h over the last 2 rides.");
	});

	it("a similar ride with no time is left out of the usual speed", () => {
		const similar = [session(1, 1, { sport: "ride", distanceKm: 40, seconds: 6000 }), session(2, 2, { sport: "ride", distanceKm: 40, seconds: undefined })];
		expect(cardioFacts(session(100, 0, { sport: "ride", distanceKm: 40, seconds: 6000 }), similar)).toContain("speed 24.0 km/h, about your usual 24.0 km/h over the last 2 rides.");
	});
});

describe("holds: the other branches", () => {
	const hold = (task: string, days: number, seconds?: number): StrengthSession => ({ task, at: at(days), reps: 0, ...(seconds === undefined ? {} : { seconds }) });

	it("a shorter hold than usual says less", () => {
		expect(strengthFacts("plank", [{ exercise: "plank", seconds: 120 }], [hold("a", 1, 150), hold("b", 2, 150)])).toEqual([
			"plank 120 s held, 30 s less than your usual 150 s over the last 2 sessions.",
		]);
	});

	it("a session with no hold seconds is left out of the usual hold", () => {
		expect(strengthFacts("plank", [{ exercise: "plank", seconds: 150 }], [hold("a", 1, 150), hold("b", 2, undefined), hold("c", 3, 150)])).toEqual([
			"plank 150 s held, about your usual 150 s over the last 3 sessions.",
		]);
	});

	it("a current session with no holds has no hold line, even when the earlier ones held", () => {
		expect(strengthFacts("plank", [{ exercise: "plank", reps: 3 }], [hold("a", 1, 150), hold("b", 2, 150)]).some((line) => line.includes(" s held"))).toBe(false);
	});
});
