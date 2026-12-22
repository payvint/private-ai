import { describe, expect, it } from "vitest";
import { secondsOf, trainingHints } from "../../../../src/workflows/training/log/hints.ts";

describe("the time of a training: minutes, hours, minutes:seconds and seconds for holds (ticket 17)", () => {
	it("reads minutes, hours with minutes, and words for them", () => {
		expect(secondsOf("55 min")).toBe(3300);
		expect(secondsOf("90 minutes")).toBe(5400);
		expect(secondsOf("1h30")).toBe(5400);
		expect(secondsOf("1 h 30 min")).toBe(5400);
		expect(secondsOf("1 hr")).toBe(3600);
		expect(secondsOf("2 hours")).toBe(7200);
	});

	it("reads hours:minutes:seconds, and minutes:seconds", () => {
		expect(secondsOf("1:30:00")).toBe(5400);
		expect(secondsOf("25:30")).toBe(1530);
	});

	it("reads seconds, which a hold uses", () => {
		expect(secondsOf("45 sec")).toBe(45);
		expect(secondsOf("60s")).toBe(60);
	});

	it("reads the time in a longer text, and says none when there is none", () => {
		expect(secondsOf("ran for 55 min")).toBe(3300);
		expect(secondsOf("10 km")).toBeUndefined();
		expect(secondsOf("3 sets of 10")).toBeUndefined();
		expect(secondsOf("ten minutes ago")).toBeUndefined();
	});
});

describe("the hints code reads in a training message (ticket 17): strength sets, cardio and numbers with no unit", () => {
	it("reads an exercise with its reps, listed or as sets times reps, in either order", () => {
		expect(trainingHints("pull ups 10, 10, 10")).toEqual([
			expect.objectContaining({ kind: "exercise", name: "pull ups", reps: [10, 10, 10] }),
		]);
		expect(trainingHints("squats 3x10")).toEqual([expect.objectContaining({ kind: "exercise", name: "squats", reps: [10, 10, 10] })]);
		expect(trainingHints("3 x 10 squats")).toEqual([expect.objectContaining({ kind: "exercise", name: "squats", reps: [10, 10, 10] })]);
	});

	it("reads the load in kilograms, before or after the sets", () => {
		expect(trainingHints("bench press 60 kg 3x8")).toEqual([
			expect.objectContaining({ kind: "exercise", name: "bench press", reps: [8, 8, 8], kg: 60 }),
		]);
		expect(trainingHints("bench press 3x8 @ 60kg")).toEqual([
			expect.objectContaining({ kind: "exercise", name: "bench press", reps: [8, 8, 8], kg: 60 }),
		]);
		expect(trainingHints("deadlift 100 kg 5, 5, 5")).toEqual([
			expect.objectContaining({ kind: "exercise", name: "deadlift", reps: [5, 5, 5], kg: 100 }),
		]);
	});

	it("converts pounds to kilograms", () => {
		const [lift] = trainingHints("bench press 135 lb 3x8");
		expect(lift).toMatchObject({ kind: "exercise", name: "bench press", reps: [8, 8, 8] });
		expect(lift && "kg" in lift ? lift.kg : 0).toBeCloseTo(61.235, 2);
	});

	it("reads a hold in seconds with no reps", () => {
		expect(trainingHints("plank 60 s")).toEqual([expect.objectContaining({ kind: "exercise", name: "plank", reps: [], seconds: 60 })]);
	});

	it("reads the sport from the sport words, with its distance, time and heart rate", () => {
		expect(trainingHints("ran 10 km")).toEqual([
			expect.objectContaining({ kind: "sport", sport: "run" }),
			expect.objectContaining({ kind: "distance", amount: 10, unit: "km" }),
		]);
		expect(trainingHints("easy run 10 km, 55 min, HR 142").map((hint) => hint.kind)).toEqual(["sport", "distance", "time", "hr"]);
	});

	it("reads each distance unit, with a space or not", () => {
		expect(trainingHints("5k")).toEqual([expect.objectContaining({ kind: "distance", amount: 5, unit: "k" })]);
		expect(trainingHints("800 m")).toEqual([expect.objectContaining({ kind: "distance", amount: 800, unit: "m" })]);
		expect(trainingHints("3 miles")).toEqual([expect.objectContaining({ kind: "distance", amount: 3, unit: "miles" })]);
	});

	it("reads a time, and does not read its hours as a heart rate", () => {
		expect(trainingHints("1 hr 30 min")).toEqual([expect.objectContaining({ kind: "time", seconds: 5400 })]);
		expect(trainingHints("rode 1h30").map((hint) => hint.kind)).toEqual(["sport", "time"]);
	});

	it("reads a heart rate after or before its word", () => {
		expect(trainingHints("HR 142")).toEqual([expect.objectContaining({ kind: "hr", hr: 142 })]);
		expect(trainingHints("142 bpm")).toEqual([expect.objectContaining({ kind: "hr", hr: 142 })]);
		expect(trainingHints("avg heart rate 150")).toEqual([expect.objectContaining({ kind: "hr", hr: 150 })]);
	});

	it("reads a number that no unit places as unknown", () => {
		expect(trainingHints("run 10")).toEqual([
			expect.objectContaining({ kind: "sport", sport: "run" }),
			expect.objectContaining({ kind: "number", amount: 10, unit: "unknown" }),
		]);
	});

	it("reads a day word and a kilogram of body weight as nothing, since a kilogram needs a lift", () => {
		expect(trainingHints("yesterday I ran 10 km").map((hint) => hint.kind)).toEqual(["sport", "distance"]);
		expect(trainingHints("I weigh 80 kg")).toEqual([]);
	});

	it("gives each hint the words it was read from, in order", () => {
		const hints = trainingHints("pull ups 10, 10, 10 and ran 10 km");
		expect(hints.map((hint) => hint.words)).toEqual(["pull ups 10, 10, 10", "ran", "10 km"]);
	});

	it("says none for text with no training in it", () => {
		expect(trainingHints("hello there")).toEqual([]);
	});
});

describe("edge readings of time, sets and the order of hints (ticket 17)", () => {
	it("reads hours of two digits, hours and minutes in words, and minutes stuck to the hour", () => {
		expect(secondsOf("12h")).toBe(43200);
		expect(secondsOf("1 hour 30 minutes")).toBe(5400);
		expect(secondsOf("1h30m")).toBe(5400);
		expect(secondsOf("10 hours, 5 km")).toBe(36000);
		expect(secondsOf("1 hard")).toBeUndefined();
	});

	it("reads seconds in their long forms, hours:minutes:seconds, and a decimal comma in minutes", () => {
		expect(secondsOf("30 second")).toBe(30);
		expect(secondsOf("30 secs")).toBe(30);
		expect(secondsOf("1:30:45")).toBe(5445);
		expect(secondsOf("12:30:00")).toBe(45000);
		expect(secondsOf("1,5 min")).toBe(90);
	});

	it("the first time in the text is the one read, whatever its unit", () => {
		expect(secondsOf("30 min then 1h")).toBe(1800);
	});

	it("reads sets of two digits, a multiplication sign, and listed reps with no spaces", () => {
		const [twelve] = trainingHints("pull ups 12x10");
		expect(twelve).toMatchObject({ kind: "exercise", name: "pull ups" });
		expect(twelve && "reps" in twelve ? twelve.reps : []).toEqual(Array(12).fill(10));
		expect(trainingHints("squats 3 × 10")).toEqual([expect.objectContaining({ kind: "exercise", name: "squats", reps: [10, 10, 10] })]);
		expect(trainingHints("pull ups 10,10,10")).toEqual([expect.objectContaining({ kind: "exercise", name: "pull ups", reps: [10, 10, 10] })]);
	});

	it("reads a number with a point as a decimal", () => {
		expect(trainingHints("run 1.5 km")).toEqual([
			expect.objectContaining({ kind: "sport", sport: "run" }),
			expect.objectContaining({ kind: "distance", amount: 1.5, unit: "km" }),
		]);
	});

	it("the name is the words before the numbers, or else the words after the last set or hold", () => {
		expect(trainingHints("3x8 squats 100 kg")).toEqual([expect.objectContaining({ kind: "exercise", name: "squats", reps: [8, 8, 8], kg: 100 })]);
		expect(trainingHints("60 s plank")).toEqual([expect.objectContaining({ kind: "exercise", name: "plank", reps: [], seconds: 60 })]);
		expect(trainingHints("10, 10, 10 pull ups")).toEqual([expect.objectContaining({ kind: "exercise", name: "pull ups", reps: [10, 10, 10] })]);
	});

	it("a heart rate before a lift is its own hint, and the lift still has its name after its sets", () => {
		expect(trainingHints("142 bpm 3x8 squats")).toEqual([
			expect.objectContaining({ kind: "hr", hr: 142 }),
			expect.objectContaining({ kind: "exercise", name: "squats", reps: [8, 8, 8] }),
		]);
	});

	it("a set with no name, and a load with no set, are not an exercise", () => {
		expect(trainingHints("3x8")).toEqual([]);
		expect(trainingHints("bench press 120 kg")).toEqual([]);
	});

	it("a lift has no kilograms or seconds it was not given", () => {
		const [squats] = trainingHints("squats 3x10");
		expect(squats).not.toHaveProperty("kg");
		expect(squats).not.toHaveProperty("seconds");
		const [plank] = trainingHints("plank 60 s");
		expect(plank).not.toHaveProperty("kg");
	});

	it("hints come in the order of the words, even when a reader takes a later span first", () => {
		expect(trainingHints("10 km in 55 min").map((hint) => hint.kind)).toEqual(["distance", "time"]);
		expect(trainingHints("easy run 10 km in 55 min, HR 142 bpm").map((hint) => hint.kind)).toEqual(["sport", "distance", "time", "hr"]);
	});
});

describe("a clock time of hours, minutes and seconds (ticket 17 review)", () => {
	it("reads h:mm:ss as a time of its seconds", () => {
		expect(trainingHints("1:30:00")).toMatchObject([{ kind: "time", seconds: 5400 }]);
	});
});

describe("sets written with a star, and sets of holds (ticket 17, round C)", () => {
	it("a star between two numbers is sets, as x and × are: 3 * 10 is three sets of 10", () => {
		const hint = trainingHints("pull ups 3 * 10")[0];
		expect(hint).toMatchObject({ kind: "exercise", name: "pull ups", reps: [10, 10, 10] });
	});

	it("a count of sets before a hold is that many holds: 10 * 15 sec is ten holds of 15 s", () => {
		expect(trainingHints("handstand 10 * 15 sec")).toEqual([
			{ kind: "exercise", name: "handstand", reps: [], seconds: 15, holds: 10, words: "handstand 10 * 15 sec" },
		]);
	});

	it("3 x 60 s is three holds of 60 s, with the x as well as the star", () => {
		expect(trainingHints("plank 3 x 60 s")).toEqual([{ kind: "exercise", name: "plank", reps: [], seconds: 60, holds: 3, words: "plank 3 x 60 s" }]);
	});

	it("a single hold has no count of holds, and 3 x 10 with no unit stays reps", () => {
		expect(trainingHints("plank 60 s")).toEqual([{ kind: "exercise", name: "plank", reps: [], seconds: 60, words: "plank 60 s" }]);
		expect(trainingHints("plank 60 s")[0]).not.toHaveProperty("holds");
		expect(trainingHints("squats 3 x 10")[0]).toMatchObject({ reps: [10, 10, 10] });
		expect(trainingHints("squats 3 x 10")[0]).not.toHaveProperty("holds");
	});

	it("the spaces around the star, the x and the unit are optional: 10*15sec and 3x60s", () => {
		expect(trainingHints("handstand 10*15sec")[0]).toMatchObject({ reps: [], seconds: 15, holds: 10 });
		expect(trainingHints("plank 3x60s")[0]).toMatchObject({ reps: [], seconds: 60, holds: 3 });
		expect(trainingHints("handstand 10 * 15sec")[0]).toMatchObject({ seconds: 15, holds: 10 });
	});

	it("the name of a hold is the words after it when none come before the numbers", () => {
		expect(trainingHints("3 x 60 s plank")[0]).toMatchObject({ kind: "exercise", name: "plank", seconds: 60, holds: 3 });
	});
});
