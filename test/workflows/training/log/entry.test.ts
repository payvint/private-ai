import { describe, expect, it } from "vitest";
import { type TrainingHint, trainingHints } from "../../../../src/workflows/training/log/hints.ts";
import { cardioLog, cleanAmount, feltOf, hintOf, kmOf, ownHints, repsOf, strengthLog } from "../../../../src/workflows/training/log/entry.ts";
import type { TrainingModelAction } from "../../../../src/workflows/training/log/schema.ts";

const day = { badDay: false };
const base = (over: Partial<TrainingModelAction>): TrainingModelAction => ({ action: "log", quote: "", sure: true, ...over }) as TrainingModelAction;

describe("the numbers of a log (ticket 17 review)", () => {
	it("a cleaned amount is a positive number, rounded to 6 decimals", () => {
		expect(cleanAmount(undefined)).toBeUndefined();
		expect(cleanAmount(0)).toBeUndefined();
		expect(cleanAmount(-2)).toBeUndefined();
		expect(cleanAmount(1.0000004)).toBe(1);
		expect(cleanAmount(2.5)).toBe(2.5);
	});

	it("a distance is km in its unit, and an unknown unit is no distance", () => {
		expect(kmOf(2, "mi")).toBeCloseTo(3.218688, 6);
		expect(kmOf(3, "zz")).toBeUndefined();
	});

	it("the first hint of a kind is the one returned, and none when there is none", () => {
		expect(hintOf(trainingHints("ran 5 km and rode 20 km"), "distance")).toMatchObject({ amount: 5 });
		expect(hintOf([] as TrainingHint[], "time")).toBeUndefined();
	});

	it("reps are the model's, with one rep count and a number of sets expanded, and zero left out", () => {
		expect(repsOf(base({ reps: [8], sets: 3 }))).toEqual([8, 8, 8]);
		expect(repsOf(base({ reps: [8, 9], sets: 3 }))).toEqual([8, 9]);
		expect(repsOf(base({ reps: [8], sets: 1 }))).toEqual([8]);
		expect(repsOf(base({ reps: [8] }))).toEqual([8]);
		expect(repsOf(base({ reps: [0, 8] }))).toEqual([8]);
		expect(repsOf(base({}))).toEqual([]);
	});

	it("a felt word is kept trimmed, and a blank one is none", () => {
		expect(feltOf(base({ felt: "  tired " }))).toEqual({ felt: "tired" });
		expect(feltOf(base({ felt: "  " }))).toStrictEqual({});
		expect(feltOf(base({}))).toStrictEqual({});
	});
});

describe("which hints belong to a log (ticket 17 review)", () => {
	it("a strength log reads the exercise hints with its exercise's key", () => {
		const hints = ownHints("squats 3x8 and pull ups 10, 10, 10", "pull up", "");
		expect(hints).toMatchObject([{ kind: "exercise", name: "pull ups", reps: [10, 10, 10] }]);
	});

	it("a cardio log reads the clause with its sport word, and the only clause when there is one", () => {
		const second = ownHints("ran 5 km and rode 20 km", "", "ride");
		expect(second).toContainEqual(expect.objectContaining({ kind: "distance", amount: 20 }));
		expect(second).not.toContainEqual(expect.objectContaining({ kind: "distance", amount: 5 }));
		expect(ownHints("ran 5 km", "", "run")).toContainEqual(expect.objectContaining({ kind: "distance", amount: 5 }));
	});

	it("a cardio log with no clause of its sport reads no hints", () => {
		expect(ownHints("ran 5 km and walked 2 km", "", "ride")).toEqual([]);
	});
});

describe("a strength log (ticket 17 review)", () => {
	it("the sets are the hint's reps, and a reps difference is named", () => {
		const quote = "pull ups 10, 10";
		expect(strengthLog(base({ exercise: "pull ups", reps: [10, 10], quote }), "pull ups", trainingHints(quote), day)).toMatchObject({
			sets: [
				{ exercise: "pull ups", reps: 10 },
				{ exercise: "pull ups", reps: 10 },
			],
			corrected: [],
		});
		expect(strengthLog(base({ exercise: "pull ups", reps: [9, 9], quote }), "pull ups", trainingHints(quote), day).corrected).toEqual(["reps_differ"]);
	});

	it("reps that differ only in length or in one place are a difference", () => {
		const quote = "pull ups 10, 10";
		const longer = strengthLog(base({ exercise: "pull ups", reps: [10, 10, 10], quote }), "pull ups", trainingHints(quote), day);
		const other = strengthLog(base({ exercise: "pull ups", reps: [10, 9], quote }), "pull ups", trainingHints(quote), day);
		expect(longer.corrected).toEqual(["reps_differ"]);
		expect(other.corrected).toEqual(["reps_differ"]);
	});

	it("a load is read from the quote, named when the model differs, and left out when there is none", () => {
		const quote = "bench press 5 x 5 at 80 kg";
		const hints = trainingHints(quote);
		const same = strengthLog(base({ exercise: "bench press", reps: [5, 5, 5, 5, 5], kg: 80, quote }), "bench press", hints, day);
		expect(same.sets[0]).toStrictEqual({ exercise: "bench press", reps: 5, kg: 80 });
		expect(same.corrected).toEqual([]);
		const off = strengthLog(base({ exercise: "bench press", reps: [5, 5, 5, 5, 5], kg: 75, quote }), "bench press", hints, day);
		expect(off.corrected).toEqual(["kg_differ"]);
		expect(off.sets[0]?.kg).toBe(80);
		const plain = strengthLog(base({ exercise: "squats", reps: [8], quote: "squats 8" }), "squats", trainingHints("squats 8"), day);
		expect(plain.sets[0]).toStrictEqual({ exercise: "squats", reps: 8 });
	});

	it("a hold is its seconds, and a seconds difference is named", () => {
		const quote = "plank 60 s";
		const hold = strengthLog(base({ exercise: "plank", quote }), "plank", trainingHints(quote), day);
		expect(hold.sets).toStrictEqual([{ exercise: "plank", seconds: 60 }]);
		expect(hold.corrected).toEqual([]);
		const off = strengthLog(base({ exercise: "plank", time: "45 s", quote }), "plank", trainingHints(quote), day);
		expect(off.sets).toStrictEqual([{ exercise: "plank", seconds: 60 }]);
		expect(off.corrected).toEqual(["seconds_differ"]);
	});

	it("the day is kept as it was given", () => {
		const log = strengthLog(base({ exercise: "pull ups", reps: [10], quote: "pull ups 10" }), "pull ups", [], { at: "t", badDay: true, day: "some day" });
		expect(log).toMatchObject({ at: "t", badDay: true, day: "some day", sport: "strength", unsure: false });
	});
});

describe("a cardio log (ticket 17 review)", () => {
	const quote = "ran 5 km in 30 min, HR 150";
	const hints = trainingHints(quote);

	it("code's distance, time and heart rate win, and each difference from the model is named", () => {
		const log = cardioLog(base({ sport: "run", hr: 140, quote }), hints, 6, 1500, "run", day);
		expect(log).toMatchObject({ sport: "run", distanceKm: 5, seconds: 1800, hr: 150, corrected: ["distance_differ", "time_differ", "hr_differ"] });
	});

	it("values that agree are not named, and a distance within a millionth is no difference", () => {
		const log = cardioLog(base({ sport: "run", hr: 150, quote }), hints, 5.0000001, 1800, "run", day);
		expect(log.corrected).toEqual([]);
		expect(log.hr).toBe(150);
	});

	it("the sport is code's sport word when it differs from the model's, and named", () => {
		const log = cardioLog(base({ quote: "rode 20 km" }), [{ kind: "sport", sport: "ride", words: "rode" }], 20, undefined, "run", day);
		expect(log).toMatchObject({ sport: "ride", corrected: ["sport_differ"] });
	});

	it("with no sport from the model, code's sport word is the sport and nothing is named", () => {
		const log = cardioLog(base({ quote: "rode 20 km" }), [{ kind: "sport", sport: "ride", words: "rode" }], 20, undefined, "", day);
		expect(log).toMatchObject({ sport: "ride", corrected: [] });
	});

	it("with no hints the model's distance stands, its heart rate is dropped and named, and a missing value is left out", () => {
		const log = cardioLog(base({ hr: 140, quote: "ran 5 km" }), [], 5, undefined, "run", day);
		expect(log).toStrictEqual({
			do: "log",
			sport: "run",
			sets: [],
			distanceKm: 5,
			words: "ran 5 km",
			unsure: false,
			corrected: ["hr_dropped"],
			badDay: false,
		});
	});
});
