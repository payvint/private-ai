import { describe, expect, it } from "vitest";
import { type TrainingChecked, type TrainingFacts, checkTrainingActions } from "../../../../src/workflows/training/log/check.ts";
import type { TrainingModelAction } from "../../../../src/workflows/training/log/schema.ts";

const SENT = "2026-12-15T10:00:00.000Z";

/** Facts for a message sent on Tuesday 15 Dec 2026 at 10:00 UTC, with a strength training (#1) and a run (#2) shown. */
function facts(over: Partial<TrainingFacts> = {}): TrainingFacts {
	return {
		message: "pull ups 10, 10, 10",
		words: "pull ups 10, 10, 10",
		trainings: {
			1: { task: "t-1", at: "2026-12-14T18:00:00.000Z", sport: "strength", exercises: ["pull ups", "squats"] },
			2: { task: "t-2", at: "2026-12-13T18:00:00.000Z", sport: "run", exercises: [] },
		},
		sentAt: SENT,
		zone: "UTC",
		...over,
	};
}

/** Facts whose message is the given text, the whole of it. */
const said = (text: string): Partial<TrainingFacts> => ({ message: text, words: text });

/** A model action with `sure` true unless the test says otherwise. */
const act = (fields: Partial<TrainingModelAction> & Pick<TrainingModelAction, "action" | "quote">): TrainingModelAction =>
	({ sure: true, ...fields }) as TrainingModelAction;

/** The checked action, as a log: a test that expects a log fails on anything else. */
function logged(checked: TrainingChecked | undefined): Extract<TrainingChecked, { do: "log" }> {
	if (checked?.do !== "log") throw new Error(`not a log: ${checked?.do}`);
	return checked;
}

const one = (action: TrainingModelAction, over: Partial<TrainingFacts> = {}) => checkTrainingActions([action], facts(over))[0];

describe("a none, and the quote (ticket 17)", () => {
	it("a none the model gives is none, with its reason", () => {
		expect(one(act({ action: "none", quote: "pull ups" }))).toEqual({ do: "none", why: "model_none" });
	});

	it("a quote that is not in your words is none, since the model made it up", () => {
		expect(one(act({ action: "log", exercise: "pull ups", reps: [10], quote: "pull ups 10 times" }), said("pull ups 10"))).toEqual({
			do: "none",
			why: "quote_not_yours",
		});
	});
});

describe("a strength log: the exercise and its sets are written in the quote (ticket 17)", () => {
	it("pull ups 10, 10, 10 is three sets of 10 pull ups", () => {
		expect(one(act({ action: "log", exercise: "pull ups", reps: [10, 10, 10], quote: "pull ups 10, 10, 10" }), said("pull ups 10, 10, 10"))).toMatchObject({
			do: "log",
			sport: "strength",
			sets: [
				{ exercise: "pull ups", reps: 10 },
				{ exercise: "pull ups", reps: 10 },
				{ exercise: "pull ups", reps: 10 },
			],
			unsure: false,
			badDay: false,
			corrected: [],
		});
	});

	it("one rep count with a number of sets expands to that many sets, with the load on each", () => {
		const checked = one(
			act({ action: "log", exercise: "bench press", reps: [8], sets: 3, kg: 60, quote: "bench press 3x8 @ 60kg" }),
			said("bench press 3x8 @ 60kg"),
		);
		expect(checked).toMatchObject({
			do: "log",
			sets: [
				{ exercise: "bench press", reps: 8, kg: 60 },
				{ exercise: "bench press", reps: 8, kg: 60 },
				{ exercise: "bench press", reps: 8, kg: 60 },
			],
		});
	});

	it("a number the model gives that the quote does not write is none, so a guess is never stored", () => {
		expect(one(act({ action: "log", exercise: "pull ups", reps: [12], quote: "pull ups 10" }), said("pull ups 10"))).toEqual({
			do: "none",
			why: "number_not_yours",
		});
		expect(one(act({ action: "log", exercise: "pull ups", sets: 4, reps: [10], quote: "pull ups 10" }), said("pull ups 10"))).toEqual({
			do: "none",
			why: "number_not_yours",
		});
	});

	it("an exercise that is not in the quote is none", () => {
		expect(one(act({ action: "log", exercise: "squats", reps: [10], quote: "pull ups 10" }), said("pull ups 10"))).toEqual({
			do: "none",
			why: "exercise_not_in_quote",
		});
	});

	it("a number written as a word is written: three sets of ten", () => {
		expect(one(act({ action: "log", exercise: "pull ups", sets: 3, reps: [10], quote: "pull ups, three sets of 10" }), said("pull ups, three sets of 10"))).toMatchObject({
			do: "log",
		});
	});

	it("a hold in seconds is a set with seconds", () => {
		expect(one(act({ action: "log", exercise: "plank", time: "60 s", quote: "plank 60 s" }), said("plank 60 s"))).toMatchObject({
			do: "log",
			sets: [{ exercise: "plank", seconds: 60 }],
		});
	});

	it("a load in kilograms that code reads as pounds is stored as the pounds converted, and the model's value is corrected", () => {
		const checked = one(act({ action: "log", exercise: "bench press", reps: [8, 8, 8], kg: 135, quote: "bench press 135 lb 3x8" }), said("bench press 135 lb 3x8"));
		expect(checked).toMatchObject({ do: "log", corrected: ["kg_differ"] });
		expect(logged(checked).sets[0]?.kg).toBeCloseTo(61.235, 2);
	});

	it("reps that differ from code's reading are corrected to code's, and the correction is named", () => {
		const checked = one(act({ action: "log", exercise: "squats", reps: [10, 10], quote: "squats 3x10" }), said("squats 3x10"));
		expect(checked).toMatchObject({ do: "log", corrected: ["reps_differ"] });
		expect(logged(checked).sets.map((set) => set.reps)).toEqual([10, 10, 10]);
	});
});

describe("a cardio log: sport, distance, time and heart rate (ticket 17)", () => {
	const run = (fields: Partial<TrainingModelAction> = {}) =>
		act({ action: "log", sport: "run", distance: 10, distanceUnit: "km", time: "55 min", hr: 142, quote: "ran 10 km in 55 min, HR 142", ...fields });

	it("a run is its own log with its kilometres, seconds and heart rate", () => {
		expect(one(run(), said("ran 10 km in 55 min, HR 142"))).toMatchObject({
			do: "log",
			sport: "run",
			distanceKm: 10,
			seconds: 3300,
			hr: 142,
			sets: [],
			unsure: false,
		});
	});

	it("a distance in miles is converted to kilometres", () => {
		const checked = one(run({ distance: 3, distanceUnit: "miles", time: undefined, hr: undefined, quote: "ran 3 miles" }), said("ran 3 miles"));
		expect(checked).toMatchObject({ do: "log" });
		expect(logged(checked).distanceKm).toBeCloseTo(4.828032, 6);
	});

	it("a sport word that is not in config is none, unless the training has an exercise", () => {
		expect(one(run({ sport: "yoga", distance: undefined, time: undefined, hr: undefined, quote: "yoga" }), said("yoga"))).toEqual({
			do: "none",
			why: "no_sport",
		});
		expect(one(act({ action: "log", sport: "yoga", exercise: "pull ups", reps: [10], quote: "pull ups 10" }), said("pull ups 10"))).toMatchObject({
			do: "log",
			sport: "strength",
		});
	});

	it("a sport word in another form is read as its sport: running is run", () => {
		expect(one(run({ sport: "running", quote: "running 10 km in 55 min, HR 142" }), said("running 10 km in 55 min, HR 142"))).toMatchObject({ sport: "run" });
	});

	it("a time that does not parse is none", () => {
		expect(one(run({ time: "a while" }), said("ran 10 km in 55 min, HR 142"))).toEqual({ do: "none", why: "bad_time" });
	});

	it("a distance with no unit and no time asks for the unit, with the number", () => {
		expect(one(act({ action: "log", sport: "run", distance: 10, quote: "ran 10" }), said("ran 10"))).toEqual(expect.objectContaining({
			do: "ask",
			ask: "unit",
			amount: 10,
			sport: "run",
			words: "ran 10",
		}));
	});

	it("a number the hints read as unknown asks for the unit even with a time", () => {
		expect(one(act({ action: "log", sport: "run", distance: 10, time: "55 min", quote: "run 10, 55 min" }), said("run 10, 55 min"))).toEqual(expect.objectContaining({
			do: "ask",
			ask: "unit",
			amount: 10,
			sport: "run",
			words: "run 10, 55 min",
		}));
	});

	it("a distance unit that config does not know is none", () => {
		expect(one(run({ distanceUnit: "furlong" }), said("ran 10 km in 55 min, HR 142"))).toEqual({ do: "none", why: "bad_unit" });
	});

	it("a distance, time or heart rate that is not plausible is none", () => {
		expect(one(run({ distance: 900, time: undefined, hr: undefined, quote: "ran 900 km" }), said("ran 900 km"))).toEqual({ do: "none", why: "implausible" });
		expect(one(run({ hr: 20, quote: "ran 10 km in 55 min, HR 20" }), said("ran 10 km in 55 min, HR 20"))).toEqual({ do: "none", why: "implausible" });
		expect(one(run({ time: "0 min", hr: undefined, quote: "ran 10 km in 0 min" }), said("ran 10 km in 0 min"))).toEqual({ do: "none", why: "implausible" });
	});

	it("a number the model gives that code reads as the same is not corrected, and a number not in the quote is none", () => {
		expect(one(run({ hr: 142 }), said("ran 10 km in 55 min, HR 142"))).toMatchObject({ do: "log", hr: 142, corrected: [] });
		expect(one(run({ hr: 150 }), said("ran 10 km in 55 min, HR 142"))).toMatchObject({ do: "log", hr: 142, corrected: ["hr_differ"] });
		expect(one(run({ distance: 12 }), said("ran 10 km in 55 min, HR 142"))).toEqual({ do: "none", why: "number_not_yours" });
	});

	it("a distance the words read in another unit is stored as code reads it, and the difference is named", () => {
		const checked = one(run({ distance: 10, distanceUnit: "miles", quote: "ran 10 km in 55 min, HR 142" }), said("ran 10 km in 55 min, HR 142"));
		expect(checked).toMatchObject({ do: "log", distanceKm: 10, corrected: ["distance_differ"] });
	});

	it("a log with a shown sport is unsure when the model says it is", () => {
		expect(one(run({ sure: false }), said("ran 10 km in 55 min, HR 142"))).toMatchObject({ do: "log", unsure: true });
	});
});

describe("the day of a log, as food's: yesterday is stored on that day, your words only (ticket 53)", () => {
	const run = (fields: Partial<TrainingModelAction> = {}) => act({ action: "log", sport: "run", distance: 10, distanceUnit: "km", quote: "ran 10 km", ...fields });

	it("a day in your words gives the log its time, at the default time of a past day", () => {
		expect(one(run({ day: "yesterday" }), said("yesterday I ran 10 km"))).toMatchObject({
			do: "log",
			at: "2026-12-14T08:00:00.000Z",
			badDay: false,
		});
	});

	it("a day that is not in your words is none", () => {
		expect(one(run({ day: "monday" }), said("I ran 10 km"))).toEqual({ do: "none", why: "day_not_yours" });
	});

	it("a day code cannot read is a bad day, with its words", () => {
		expect(one(run({ day: "a long time ago" }), said("a long time ago I ran 10 km"))).toMatchObject({ do: "log", badDay: true, day: "a long time ago" });
	});

	it("the message's own day gives no time", () => {
		const today = one(run({ day: "today" }), said("today I ran 10 km"));
		expect(today).toMatchObject({ do: "log", badDay: false });
		expect(today).not.toHaveProperty("at");
	});
});

describe("logs of one message: strength exercises on the same day are one training, a run is its own (ticket 17)", () => {
	it("two strength logs of one day are one training with their sets together", () => {
		const checked = checkTrainingActions(
			[
				act({ action: "log", exercise: "pull ups", reps: [10, 10], quote: "pull ups 10, 10" }),
				act({ action: "log", exercise: "squats", reps: [5], sets: 2, quote: "squats 2 x 5" }),
			],
			facts({ message: "pull ups 10, 10 and squats 2 x 5", words: "pull ups 10, 10 and squats 2 x 5" }),
		);
		expect(checked).toHaveLength(1);
		expect(checked[0]).toMatchObject({
			do: "log",
			sets: [
				{ exercise: "pull ups", reps: 10 },
				{ exercise: "pull ups", reps: 10 },
				{ exercise: "squats", reps: 5 },
				{ exercise: "squats", reps: 5 },
			],
		});
	});

	it("the training is unsure when any of its logs is", () => {
		const checked = checkTrainingActions(
			[act({ action: "log", exercise: "pull ups", reps: [10], quote: "pull ups 10" }), act({ action: "log", exercise: "squats", reps: [5], sure: false, quote: "squats 5" })],
			facts({ message: "pull ups 10 and squats 5", words: "pull ups 10 and squats 5" }),
		);
		expect(checked[0]).toMatchObject({ do: "log", unsure: true });
	});

	it("a run and a lift are two logs, each its own training", () => {
		const checked = checkTrainingActions(
			[
				act({ action: "log", sport: "run", distance: 10, distanceUnit: "km", quote: "ran 10 km" }),
				act({ action: "log", exercise: "pull ups", reps: [10], quote: "pull ups 10" }),
			],
			facts({ message: "ran 10 km, pull ups 10", words: "ran 10 km, pull ups 10" }),
		);
		expect(checked.map((item) => item.do)).toEqual(["log", "log"]);
	});
});

describe("a change of a shown training, and a removal (ticket 17)", () => {
	it("a change of a shown reps value is a change, with the value written in the quote", () => {
		expect(one(act({ action: "change", record: 1, field: "reps", value: 12, quote: "it was 12 reps" }), said("no, it was 12 reps"))).toEqual({
			do: "change",
			record: 1,
			field: "reps",
			value: 12,
			words: "it was 12 reps",
			unsure: false,
		});
	});

	it("a change of a training that was not shown is none", () => {
		expect(one(act({ action: "change", record: 9, field: "reps", value: 12, quote: "it was 12 reps" }), said("it was 12 reps"))).toEqual({
			do: "none",
			why: "no_record",
		});
	});

	it("a change of a field that is not one of the five is none", () => {
		expect(one(act({ action: "change", record: 1, field: "pace", value: 5, quote: "pace 5" }), said("pace 5"))).toEqual({ do: "none", why: "bad_field" });
	});

	it("a change whose value is not written in the quote, or is not plausible, is none", () => {
		expect(one(act({ action: "change", record: 1, field: "reps", value: 12, quote: "it was ten reps" }), said("it was ten reps"))).toEqual({
			do: "none",
			why: "number_not_yours",
		});
		expect(one(act({ action: "change", record: 1, field: "reps", value: 400, quote: "it was 400 reps" }), said("it was 400 reps"))).toEqual({
			do: "none",
			why: "implausible",
		});
	});

	it("a removal of a shown training is a remove, and of one not shown is none", () => {
		expect(one(act({ action: "remove", record: 2, quote: "drop the run" }), said("drop the run"))).toEqual({ do: "remove", record: 2, unsure: false });
		expect(one(act({ action: "remove", record: 9, quote: "drop it" }), said("drop it"))).toEqual({ do: "none", why: "no_record" });
	});
});

describe("edge cases of the checks (ticket 17): the boundaries, the words that count, and the groups", () => {
	it("a change of each field: its value in range is a change, and one out of range is implausible", () => {
		const change = (field: string, value: number, quote: string) => one(act({ action: "change", record: 1, field, value, quote }), said(quote));
		expect(change("kg", 80, "it was 80 kg")).toMatchObject({ do: "change", field: "kg", value: 80 });
		expect(change("kg", 900, "it was 900 kg")).toEqual({ do: "none", why: "implausible" });
		expect(change("distance", 5, "it was 5 km")).toMatchObject({ do: "change", field: "distance", value: 5 });
		expect(change("distance", 500, "it was 500 km")).toEqual({ do: "none", why: "implausible" });
		expect(change("time", 55, "it was 55 min")).toMatchObject({ do: "change", field: "time", value: 55 });
		expect(change("time", 2000, "it was 2000 min")).toEqual({ do: "none", why: "implausible" });
		expect(change("hr", 150, "HR was 150")).toMatchObject({ do: "change", field: "hr", value: 150 });
		expect(change("hr", 20, "HR was 20")).toEqual({ do: "none", why: "implausible" });
	});

	it("the bounds of reps are in range: one and three hundred are changes, and 301 is implausible", () => {
		const change = (value: number, quote: string) => one(act({ action: "change", record: 1, field: "reps", value, quote }), said(quote));
		expect(change(1, "it was 1 rep")).toMatchObject({ do: "change", value: 1 });
		expect(change(300, "it was 300 reps")).toMatchObject({ do: "change", value: 300 });
		expect(change(301, "it was 301 reps")).toEqual({ do: "none", why: "implausible" });
	});

	it("a change or a removal that the model is not sure of is unsure", () => {
		expect(one(act({ action: "change", record: 1, field: "reps", value: 12, quote: "it was 12 reps", sure: false }), said("it was 12 reps"))).toMatchObject({
			do: "change",
			unsure: true,
		});
		expect(one(act({ action: "remove", record: 2, quote: "drop the run", sure: false }), said("drop the run"))).toEqual({
			do: "remove",
			record: 2,
			unsure: true,
		});
	});

	it("a removal of a training with no record is none, and so is a change of no field", () => {
		expect(one(act({ action: "remove", quote: "drop it" }), said("drop it"))).toEqual({ do: "none", why: "no_record" });
		expect(one(act({ action: "change", record: 1, quote: "it was 12" }), said("it was 12"))).toEqual({ do: "none", why: "bad_field" });
	});

	it("the bounds of reps and sets in a log are in range, and beyond them is implausible", () => {
		expect(one(act({ action: "log", exercise: "pull ups", reps: [1], quote: "pull ups 1" }), said("pull ups 1"))).toMatchObject({ do: "log" });
		expect(one(act({ action: "log", exercise: "pull ups", reps: [300], quote: "pull ups 300" }), said("pull ups 300"))).toMatchObject({ do: "log" });
		expect(one(act({ action: "log", exercise: "pull ups", reps: [301], quote: "pull ups 301" }), said("pull ups 301"))).toEqual({
			do: "none",
			why: "implausible",
		});
		expect(one(act({ action: "log", exercise: "pull ups", reps: [10], sets: 31, quote: "31 sets of 10 pull ups" }), said("31 sets of 10 pull ups"))).toEqual({
			do: "none",
			why: "implausible",
		});
	});

	it("a load in a log must be in range: 600 kg is implausible", () => {
		expect(one(act({ action: "log", exercise: "squats", reps: [5], sets: 3, kg: 600, quote: "squats 600 kg 3x5" }), said("squats 600 kg 3x5"))).toEqual({
			do: "none",
			why: "implausible",
		});
	});

	it("a hold is in seconds from one second to a day, and 0 seconds or more than a day is implausible", () => {
		const plank = (time: string) => one(act({ action: "log", exercise: "plank", time, quote: `plank ${time}` }), said(`plank ${time}`));
		expect(plank("1 s")).toMatchObject({ do: "log", sets: [{ exercise: "plank", seconds: 1 }] });
		expect(plank("86400 s")).toMatchObject({ do: "log", sets: [{ exercise: "plank", seconds: 86400 }] });
		expect(plank("86401 s")).toEqual({ do: "none", why: "implausible" });
		expect(plank("0 s")).toEqual({ do: "none", why: "implausible" });
	});

	it("an exercise is written as its name, without the spaces around it", () => {
		expect(one(act({ action: "log", exercise: "  pull ups  ", reps: [10], quote: "pull ups 10" }), said("pull ups 10"))).toMatchObject({
			do: "log",
			sets: [{ exercise: "pull ups", reps: 10 }],
		});
	});

	it("a sport with spaces around it is still its sport, and a training with no sport or exercise is none", () => {
		expect(one(act({ action: "log", sport: " run ", distance: 10, distanceUnit: "km", quote: "ran 10 km" }), said("ran 10 km"))).toMatchObject({
			do: "log",
			sport: "run",
		});
		expect(one(act({ action: "log", distance: 10, distanceUnit: "km", quote: "10 km" }), said("10 km"))).toEqual({ do: "none", why: "no_sport" });
	});

	it("a quote is yours when it is in the message, even if not in the words; an empty quote never is; spaces do not matter", () => {
		expect(
			one(act({ action: "log", sport: "run", distance: 10, distanceUnit: "km", quote: "ran 10 km" }), {
				message: "I ran 10 km today and rested",
				words: "rested",
			}),
		).toMatchObject({ do: "log", distanceKm: 10 });
		expect(one(act({ action: "log", exercise: "pull ups", reps: [10], quote: "" }), said("pull ups 10"))).toEqual({
			do: "none",
			why: "quote_not_yours",
		});
		expect(one(act({ action: "log", exercise: "pull ups", reps: [10], quote: " pull ups 10 " }), said("pull ups 10"))).toMatchObject({ do: "log" });
		expect(one(act({ action: "log", exercise: "pull ups", reps: [10], quote: "pull  ups 10" }), said("pull ups 10"))).toMatchObject({ do: "log" });
	});

	it("a distance of zero the words read is implausible, and a distance the words give a unit for is in km with no ask", () => {
		expect(one(act({ action: "log", sport: "run", distance: 0, distanceUnit: "km", quote: "ran 0 km" }), said("ran 0 km"))).toEqual({
			do: "none",
			why: "implausible",
		});
		expect(one(act({ action: "log", sport: "run", distance: 10, quote: "ran 10 km" }), said("ran 10 km"))).toMatchObject({ do: "log", distanceKm: 10 });
	});

	it("a day of only spaces is no day", () => {
		const checked = one(act({ action: "log", sport: "run", distance: 10, distanceUnit: "km", day: "  ", quote: "ran 10 km" }), said("ran 10 km"));
		expect(checked).toMatchObject({ do: "log", badDay: false });
		expect(checked).not.toHaveProperty("at");
	});

	it("a felt word is kept when there is one", () => {
		expect(one(act({ action: "log", sport: "run", distance: 10, distanceUnit: "km", felt: "easy", quote: "ran 10 km" }), said("ran 10 km, easy"))).toMatchObject({
			felt: "easy",
		});
	});

	it("strength logs on different days are two trainings, and a bad day is its own group", () => {
		const two = checkTrainingActions(
			[
				act({ action: "log", exercise: "pull ups", reps: [10], quote: "pull ups 10" }),
				act({ action: "log", exercise: "squats", reps: [5], day: "yesterday", quote: "squats 5" }),
			],
			facts({ message: "pull ups 10 and squats 5 yesterday", words: "pull ups 10 and squats 5 yesterday" }),
		);
		expect(two.map((item) => (item.do === "log" ? item.sets.length : -1))).toEqual([1, 1]);
		const bad = checkTrainingActions(
			[
				act({ action: "log", exercise: "pull ups", reps: [10], day: "a long time ago", quote: "pull ups 10" }),
				act({ action: "log", exercise: "squats", reps: [5], quote: "squats 5" }),
			],
			facts({ message: "a long time ago pull ups 10 and squats 5", words: "a long time ago pull ups 10 and squats 5" }),
		);
		expect(bad.map((item) => (item.do === "log" ? item.badDay : "other"))).toEqual([true, false]);
	});

	it("strength logs of one day merge, with the corrections of each and the words of each", () => {
		const merged = checkTrainingActions(
			[
				act({ action: "log", exercise: "squats", reps: [10, 10], quote: "squats 3x10" }),
				act({ action: "log", exercise: "pull ups", reps: [10, 10], quote: "pull ups 10, 10" }),
			],
			facts({ message: "squats 3x10 and pull ups 10, 10", words: "squats 3x10 and pull ups 10, 10" }),
		);
		expect(merged).toHaveLength(1);
		expect(logged(merged[0])).toMatchObject({
			corrected: ["reps_differ"],
			words: "squats 3x10; pull ups 10, 10",
		});
		expect(logged(merged[0]).sets.map((set) => set.exercise)).toEqual(["squats", "squats", "squats", "pull ups", "pull ups"]);
	});
});

describe("each log reads only its own hints (ticket 17 review)", () => {
	it("two strength logs of one quote keep their own reps: squats 3 x 8 are not the pull-ups' 10s", () => {
		const quote = "pull ups 10, 10, 10 and squats 3x8";
		const out = checkTrainingActions(
			[
				act({ action: "log", exercise: "pull ups", reps: [10, 10, 10], quote }),
				act({ action: "log", exercise: "squats", reps: [8], sets: 3, quote }),
			],
			facts(said(quote)),
		);
		expect(out).toHaveLength(1);
		const log = logged(out[0]);
		expect(log.sets.map((set) => [set.exercise, set.reps])).toEqual([
			["pull ups", 10],
			["pull ups", 10],
			["pull ups", 10],
			["squats", 8],
			["squats", 8],
			["squats", 8],
		]);
		expect(log.corrected).toEqual([]);
		expect(log.words).toBe(quote);
	});

	it("ran 5 km and rode 20 km: the ride is a ride of 20 km, each with its own reading", () => {
		const quote = "ran 5 km and rode 20 km";
		const out = checkTrainingActions(
			[
				act({ action: "log", sport: "run", distance: 5, distanceUnit: "km", quote }),
				act({ action: "log", sport: "ride", distance: 20, distanceUnit: "km", quote }),
			],
			facts(said(quote)),
		);
		expect(out).toHaveLength(2);
		expect(logged(out[0])).toMatchObject({ sport: "run", distanceKm: 5, corrected: [] });
		expect(logged(out[1])).toMatchObject({ sport: "ride", distanceKm: 20, corrected: [] });
	});

	it("a model's exercise with the same key as the words' exercise takes that exercise's reps", () => {
		const quote = "squats 3x8 and pull ups 10, 10, 10";
		const out = checkTrainingActions([act({ action: "log", exercise: "pull up", reps: [10], sets: 3, quote })], facts(said(quote)));
		const log = logged(out[0]);
		expect(log.sets.map((set) => set.reps)).toEqual([10, 10, 10]);
		expect(log.corrected).toEqual([]);
	});

	it("with no hint of its own, a log keeps the model's numbers and is not corrected", () => {
		const quote = "squats 8 reps, 3 sets";
		const out = checkTrainingActions([act({ action: "log", exercise: "squats", reps: [8], sets: 3, quote })], facts(said(quote)));
		const log = logged(out[0]);
		expect(log.sets.map((set) => set.reps)).toEqual([8, 8, 8]);
		expect(log.corrected).toEqual([]);
	});

	it("a distance in miles is stored in km", () => {
		const quote = "ran 3 mi";
		const out = checkTrainingActions([act({ action: "log", sport: "run", distance: 3, distanceUnit: "mi", quote })], facts(said(quote)));
		expect(logged(out[0]).distanceKm).toBeCloseTo(4.828032, 6);
	});

	it("with no unit from the model, the unit the words give sets the km", () => {
		const quote = "ran 3 mi";
		const out = checkTrainingActions([act({ action: "log", sport: "run", distance: 3, quote })], facts(said(quote)));
		expect(logged(out[0]).distanceKm).toBeCloseTo(4.828032, 6);
	});

	it("a non-whole rep written in the quote is implausible, not a log", () => {
		const quote = "pull ups 10.5";
		const out = checkTrainingActions([act({ action: "log", exercise: "pull ups", reps: [10.5], quote })], facts(said(quote)));
		expect(out[0]).toEqual({ do: "none", why: "implausible" });
	});
});

describe("sets with a star, and sets of holds in a log (ticket 17, round C)", () => {
	it("handstand 10 * 15 sec is ten holds of 15 s", () => {
		const quote = "handstand 10 * 15 sec";
		const log = one(act({ action: "log", exercise: "handstand", sets: 10, time: "15 sec", quote }), said(quote));
		expect(log).toMatchObject({ do: "log", sport: "strength", corrected: [] });
		expect(logged(log).sets).toHaveLength(10);
		expect(logged(log).sets.every((set) => set.exercise === "handstand" && set.seconds === 15 && set.reps === undefined)).toBe(true);
	});

	it("with no hold in the words code reads, the model's sets and time make that many holds", () => {
		const quote = "plank 3 times 1 min";
		const log = one(act({ action: "log", exercise: "plank", sets: 3, time: "1 min", quote }), said(quote));
		expect(logged(log).sets).toStrictEqual([
			{ exercise: "plank", seconds: 60 },
			{ exercise: "plank", seconds: 60 },
			{ exercise: "plank", seconds: 60 },
		]);
	});

	it("a star in pull ups 3 * 10 is three sets of 10 reps", () => {
		const quote = "pull ups 3 * 10";
		const log = one(act({ action: "log", exercise: "pull ups", reps: [10], sets: 3, quote }), said(quote));
		expect(logged(log).sets.map((set) => set.reps)).toStrictEqual([10, 10, 10]);
	});
});

describe("how it went, for each exercise of a strength message (ticket 17, round C)", () => {
	const three = [
		"pull ups 10, 10, 10 - did well",
		"handstand 10 * 15 sec",
		"push ups decline 15, 15, last one was very hard",
	].join("\n");
	const threeActions = (): TrainingModelAction[] => [
		act({ action: "log", exercise: "pull ups", reps: [10, 10, 10], felt: "did well", quote: "pull ups 10, 10, 10 - did well" }),
		act({ action: "log", exercise: "handstand", sets: 10, time: "15 sec", quote: "handstand 10 * 15 sec" }),
		act({ action: "log", exercise: "push ups decline", reps: [15, 15], felt: "last one was very hard", quote: "push ups decline 15, 15, last one was very hard" }),
	];

	it("three lines are one strength training: three exercises, ten handstand holds, and each felt kept with its name", () => {
		const checked = checkTrainingActions(threeActions(), facts({ message: three, words: three }));
		expect(checked).toHaveLength(1);
		const log = logged(checked[0]);
		expect(log.sets).toHaveLength(3 + 10 + 2);
		expect(log.sets.filter((set) => set.exercise === "handstand")).toHaveLength(10);
		expect(log.felt).toBe("pull ups: did well; push ups decline: last one was very hard");
		expect(log.corrected).toEqual([]);
	});

	it("a felt that is not in your words is dropped, the log stays, and the check names it", () => {
		const invented = [act({ action: "log", exercise: "pull ups", reps: [10], felt: "felt amazing", quote: "pull ups 10" })];
		const log = logged(checkTrainingActions(invented, facts({ message: "pull ups 10", words: "pull ups 10" }))[0]);
		expect(log.felt).toBeUndefined();
		expect(log.corrected).toEqual(["felt_not_yours"]);
		expect(log.sets).toHaveLength(1);
	});

	it("a felt for the whole training, such as all good today, is kept as it is when the message is one exercise", () => {
		const whole = "pull ups 10, 10, 10 - all good today";
		const action = act({ action: "log", exercise: "pull ups", reps: [10, 10, 10], felt: "all good today", quote: "pull ups 10, 10, 10" });
		expect(logged(checkTrainingActions([action], facts({ message: whole, words: whole }))[0]).felt).toBe("all good today");
	});

	it("a felt the same on every merged log is kept once, without names", () => {
		const text = "pull ups 10, 10 - all good today\nhandstand 10 * 15 sec - all good today";
		const actions = [
			act({ action: "log", exercise: "pull ups", reps: [10, 10], felt: "all good today", quote: "pull ups 10, 10 - all good today" }),
			act({ action: "log", exercise: "handstand", sets: 10, time: "15 sec", felt: "all good today", quote: "handstand 10 * 15 sec - all good today" }),
		];
		expect(logged(checkTrainingActions(actions, facts({ message: text, words: text }))[0]).felt).toBe("all good today");
	});

	it("merged logs with no felt have no felt at all", () => {
		const text = "pull ups 10, 10\nhandstand 10 * 15 sec";
		const actions = [
			act({ action: "log", exercise: "pull ups", reps: [10, 10], quote: "pull ups 10, 10" }),
			act({ action: "log", exercise: "handstand", sets: 10, time: "15 sec", quote: "handstand 10 * 15 sec" }),
		];
		expect(logged(checkTrainingActions(actions, facts({ message: text, words: text }))[0])).not.toHaveProperty("felt");
	});

	it("one felt among several exercises is named with its exercise, and the others have none", () => {
		const text = "pull ups 10, 10 - hard\nhandstand 10 * 15 sec";
		const actions = [
			act({ action: "log", exercise: "pull ups", reps: [10, 10], felt: "hard", quote: "pull ups 10, 10 - hard" }),
			act({ action: "log", exercise: "handstand", sets: 10, time: "15 sec", quote: "handstand 10 * 15 sec" }),
		];
		expect(logged(checkTrainingActions(actions, facts({ message: text, words: text }))[0]).felt).toBe("pull ups: hard");
	});
});

describe("the sets count is used only to expand one rep count (ticket 17, eval part 1)", () => {
	it("pull ups 10, 10, 10 with sets 3, which the words do not write: three sets of 10", () => {
		expect(one(act({ action: "log", exercise: "pull ups", reps: [10, 10, 10], sets: 3, quote: "pull ups 10, 10, 10" }), said("pull ups 10, 10, 10"))).toMatchObject({
			do: "log",
			sets: [
				{ exercise: "pull ups", reps: 10 },
				{ exercise: "pull ups", reps: 10 },
				{ exercise: "pull ups", reps: 10 },
			],
		});
	});

	it("ran 5 km then pull ups 10, 10, 10 with sets 1: the run, then three sets of 10", () => {
		const message = "ran 5 km then pull ups 10, 10, 10";
		const checked = checkTrainingActions(
			[
				act({ action: "log", sport: "run", distance: 5, distanceUnit: "km", quote: "ran 5 km" }),
				act({ action: "log", exercise: "pull ups", reps: [10, 10, 10], sets: 1, quote: "pull ups 10, 10, 10" }),
			],
			facts(said(message)),
		);
		expect(checked[0]).toMatchObject({ do: "log", sport: "run", distanceKm: 5 });
		expect(checked[1]).toMatchObject({ do: "log", sport: "strength", sets: [{ reps: 10 }, { reps: 10 }, { reps: 10 }] });
	});

	it("3x10 is one rep count of ten and three sets, the 3 written in the quote", () => {
		expect(one(act({ action: "log", exercise: "pull ups", reps: [10], sets: 3, quote: "pull ups 3x10" }), said("pull ups 3x10"))).toMatchObject({
			do: "log",
			sets: [
				{ exercise: "pull ups", reps: 10 },
				{ exercise: "pull ups", reps: 10 },
				{ exercise: "pull ups", reps: 10 },
			],
		});
	});

	it("one rep count expanded to a sets count the words do not write is a number that is not yours", () => {
		expect(one(act({ action: "log", exercise: "pull ups", reps: [10], sets: 3, quote: "pull ups 10" }), said("pull ups 10"))).toEqual({
			do: "none",
			why: "number_not_yours",
		});
	});

	it("sets with two or more reps is ignored: not checked, not used", () => {
		expect(one(act({ action: "log", exercise: "pull ups", reps: [10, 10], sets: 5, quote: "pull ups 10, 10" }), said("pull ups 10, 10"))).toMatchObject({
			do: "log",
			sets: [
				{ exercise: "pull ups", reps: 10 },
				{ exercise: "pull ups", reps: 10 },
			],
		});
	});

	it("a sets count of one is not used: one rep count is one set", () => {
		expect(one(act({ action: "log", exercise: "pull ups", reps: [10], sets: 1, quote: "pull ups 10" }), said("pull ups 10"))).toMatchObject({
			do: "log",
			sets: [{ exercise: "pull ups", reps: 10 }],
		});
	});
});

describe("a log with no sport or exercise: code reads them from the quote (ticket 17, eval part 2)", () => {
	it("yesterday I ran 10 km, with no sport and no distance from the model: a run of 10 km on yesterday", () => {
		const item = one(act({ action: "log", quote: "yesterday I ran 10 km", day: "yesterday," }), said("yesterday I ran 10 km"));
		expect(item).toMatchObject({ do: "log", sport: "run", distanceKm: 10, badDay: false });
		expect(logged(item).at?.startsWith("2026-12-14")).toBe(true);
	});

	it("a quote with one exercise and its sets, and no exercise from the model: the exercise and its three sets", () => {
		expect(one(act({ action: "log", quote: "pull ups 10, 10, 10" }), said("pull ups 10, 10, 10"))).toMatchObject({
			do: "log",
			sport: "strength",
			sets: [
				{ exercise: "pull ups", reps: 10 },
				{ exercise: "pull ups", reps: 10 },
				{ exercise: "pull ups", reps: 10 },
			],
		});
	});

	it("a quote with no sport word and no exercise stays no sport", () => {
		expect(one(act({ action: "log", quote: "went out 10 km" }), said("went out 10 km"))).toEqual({ do: "none", why: "no_sport" });
	});

	it("a quote with two sport words and no exercise is no sport: which one is not read", () => {
		expect(one(act({ action: "log", quote: "ran and rode 10 km" }), said("ran and rode 10 km"))).toEqual({ do: "none", why: "no_sport" });
	});

	it("a sport word the model wrote that config does not know is no sport, even when the quote has one", () => {
		expect(one(act({ action: "log", sport: "sprint", quote: "ran 10 km" }), said("ran 10 km"))).toEqual({ do: "none", why: "no_sport" });
	});
});

describe("the day words with punctuation after them (ticket 17, eval part 3)", () => {
	it("yesterday, with a trailing comma is yesterday: the run is stored at yesterday's time", () => {
		const message = "yesterday I ran 10 km";
		const item = one(act({ action: "log", sport: "run", distance: 10, distanceUnit: "km", day: "yesterday,", quote: "ran 10 km" }), said(message));
		expect(item).toMatchObject({ do: "log", sport: "run", distanceKm: 10, badDay: false });
		expect(logged(item).at?.startsWith("2026-12-14")).toBe(true);
	});
});

describe("holds code read: the sets are code's holds, and the model's reps differ (ticket 17, eval part 4)", () => {
	it("handstand 10 * 15 sec, with the model's reps [10]: ten holds of 15 s, and reps_differ is named", () => {
		const item = logged(
			one(act({ action: "log", exercise: "handstand", reps: [10], time: "15 sec", sure: false, quote: "handstand 10 * 15 sec" }), said("handstand 10 * 15 sec")),
		);
		expect(item.sets).toEqual(Array.from({ length: 10 }, () => ({ exercise: "handstand", seconds: 15 })));
		expect(item.corrected).toEqual(["reps_differ"]);
		expect(item.unsure).toBe(true);
	});

	it("plank 60 s with no reps from the model is one hold of 60 s, as before", () => {
		expect(logged(one(act({ action: "log", exercise: "plank", time: "60 s", quote: "plank 60 s" }), said("plank 60 s"))).sets).toEqual([
			{ exercise: "plank", seconds: 60 },
		]);
	});
});

describe("a heart rate the model made up is dropped, not a refusal (eval 2, part 2)", () => {
	it("rode 40 km in 1h30 with the model's hr 5400 logs the ride with no heart rate, and names the drop", () => {
		const quote = "rode 40 km in 1h30";
		const checked = one(act({ action: "log", sport: "ride", distance: 40, distanceUnit: "km", time: "1h30", hr: 5400, quote }), said(quote));
		expect(checked).toMatchObject({ do: "log", sport: "ride", distanceKm: 40, seconds: 5400, corrected: ["hr_dropped"] });
		expect(logged(checked)).not.toHaveProperty("hr");
	});

	it("easy run 10 km, 55 min, HR 142 with the model's hr 142 still stores HR 142", () => {
		const quote = "easy run 10 km, 55 min, HR 142";
		const checked = one(act({ action: "log", sport: "run", distance: 10, distanceUnit: "km", time: "55 min", hr: 142, quote }), said(quote));
		expect(checked).toMatchObject({ do: "log", hr: 142, corrected: [] });
	});
});
