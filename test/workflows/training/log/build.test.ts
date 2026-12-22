import { describe, expect, it } from "vitest";
import { applyChange, planTraining, trainingOfLog, unitEntryOf } from "../../../../src/workflows/training/log/build.ts";
import type { Log, TrainingChecked } from "../../../../src/workflows/training/log/check.ts";
import type { CurrentTraining } from "../../../../src/store/trainings.ts";

const AT = "2026-12-15T08:00:00.000Z";
const STRENGTH: CurrentTraining = { id: 11, task: "t-1", at: AT, sport: "strength", words: "pull ups", sets: [{ exercise: "pull ups", reps: 10 }, { exercise: "pull ups", reps: 9 }] };
const RUN: CurrentTraining = { id: 12, task: "t-2", at: AT, sport: "run", words: "ran 5 km", sets: [], distanceKm: 5, seconds: 1800 };
const SHOWN = { 1: STRENGTH, 2: RUN };

/** A checked log of the given values, as the check makes one. */
function log(fields: Partial<Log> = {}): Log {
	return { do: "log", sport: "run", sets: [], words: "ran 5 km", unsure: false, corrected: [], badDay: false, ...fields };
}

describe("applyChange: a field of a shown training takes the new value, or the training is not changed", () => {
	it("reps set every set that had reps, on a strength training", () => {
		expect(applyChange(STRENGTH, "reps", 12)?.sets).toEqual([
			{ exercise: "pull ups", reps: 12 },
			{ exercise: "pull ups", reps: 12 },
		]);
	});

	it("reps that are not whole, or on a run, change nothing", () => {
		expect(applyChange(STRENGTH, "reps", 12.5)).toBeUndefined();
		expect(applyChange(RUN, "reps", 12)).toBeUndefined();
	});

	it("reps on a set with no reps (a hold) leaves that set as it is", () => {
		const hold: CurrentTraining = { ...STRENGTH, sets: [{ exercise: "plank", seconds: 60 }, { exercise: "plank", reps: 3 }] };
		expect(applyChange(hold, "reps", 5)?.sets).toEqual([
			{ exercise: "plank", seconds: 60 },
			{ exercise: "plank", reps: 5 },
		]);
	});

	it("kg sets the load of every set of a strength training, and a run has no load", () => {
		expect(applyChange(STRENGTH, "kg", 60)?.sets.every((set) => set.kg === 60)).toBe(true);
		expect(applyChange(RUN, "kg", 60)).toBeUndefined();
	});

	it("distance is kilometres on a run, and none on a strength training", () => {
		expect(applyChange(RUN, "distance", 7)).toMatchObject({ distanceKm: 7 });
		expect(applyChange(STRENGTH, "distance", 7)).toBeUndefined();
	});

	it("time is minutes on a run, kept as whole seconds, and none on a strength training", () => {
		expect(applyChange(RUN, "time", 25.5)).toMatchObject({ seconds: 1530 });
		expect(applyChange(STRENGTH, "time", 25)).toBeUndefined();
	});

	it("hr is a whole number on any training, and not one that is not whole", () => {
		expect(applyChange(RUN, "hr", 150)).toMatchObject({ hr: 150 });
		expect(applyChange(RUN, "hr", 150.5)).toBeUndefined();
	});
});

describe("trainingOfLog keeps only the values a log has", () => {
	it("a log with its values gives them all, and a log with none gives only its sport and words", () => {
		expect(trainingOfLog(log({ distanceKm: 5, seconds: 1800, hr: 150, felt: "easy" }))).toEqual({
			sport: "run",
			sets: [],
			distanceKm: 5,
			seconds: 1800,
			hr: 150,
			felt: "easy",
			words: "ran 5 km",
		});
		expect(trainingOfLog(log())).toEqual({ sport: "run", sets: [], words: "ran 5 km" });
	});
});

describe("unitEntryOf: a number with no unit is read as kilometres or as minutes, each only when its range allows it", () => {
	it("10 is both a distance and a time, and each reading stores its own value", () => {
		const entry = unitEntryOf({ do: "ask", ask: "unit", amount: 10, sport: "run", words: "ran 10", base: log() }, AT);
		expect(entry.km).toMatchObject({ do: "store", training: { distanceKm: 10 } });
		expect(entry.min).toMatchObject({ do: "store", training: { seconds: 600 } });
	});

	it("5000 is neither, so there is no reading", () => {
		const entry = unitEntryOf({ do: "ask", ask: "unit", amount: 5000, sport: "run", words: "ran 5000", base: log() }, AT);
		expect(entry).toEqual({ do: "unit", amount: 5000 });
	});

	it("500 fits minutes but not kilometres, so only the minutes reading is kept", () => {
		const entry = unitEntryOf({ do: "ask", ask: "unit", amount: 500, sport: "run", words: "ran 500", base: log() }, AT);
		expect(entry.km).toBeUndefined();
		expect(entry.min).toMatchObject({ do: "store" });
	});
});

describe("planTraining: the sure writes are made, one question is held, and the rest is said as not logged", () => {
	const plan = (checked: TrainingChecked[]) => planTraining(checked, SHOWN, AT);

	it("a sure log is written at the time the message was sent", () => {
		expect(plan([log({ distanceKm: 5 })])).toEqual({ writes: [{ do: "store", at: AT, training: expect.objectContaining({ distanceKm: 5 }) }], extra: false });
	});

	it("a log of a bad day, or a none, writes nothing", () => {
		expect(plan([log({ badDay: true }), { do: "none", why: "model_none" }])).toEqual({ writes: [], extra: false });
	});

	it("an unsure log is held as a confirmation, and writes nothing", () => {
		const result = plan([log({ unsure: true })]);
		expect(result.writes).toEqual([]);
		expect(result.question).toMatchObject({ kind: "confirm", write: { do: "store" } });
	});

	it("a distance with no unit is held as a unit question", () => {
		const result = plan([{ do: "ask", ask: "unit", amount: 10, sport: "run", words: "ran 10", base: log() }]);
		expect(result.question).toMatchObject({ kind: "unit", amount: 10 });
		expect(result.writes).toEqual([]);
	});

	it("a distance that fits neither unit is not asked about", () => {
		expect(plan([{ do: "ask", ask: "unit", amount: 5000, sport: "run", words: "ran 5000", base: log() }])).toEqual({ writes: [], extra: false });
	});

	it("an unsure change is held as a confirmation, and a sure change stores the training again by its id", () => {
		expect(plan([{ do: "change", record: 1, field: "reps", value: 12, words: "12 reps", unsure: true }]).question).toMatchObject({ kind: "confirm", write: { do: "change", id: 11 } });
		expect(plan([{ do: "change", record: 1, field: "reps", value: 12, words: "12 reps", unsure: false }]).writes).toEqual([
			{ do: "change", id: 11, at: AT, training: expect.objectContaining({ sport: "strength" }) },
		]);
	});

	it("a change of the second training of a message changes only that training, by its own id", () => {
		expect(plan([{ do: "change", record: 2, field: "distance", value: 6, words: "6 km", unsure: false }]).writes).toEqual([
			{ do: "change", id: 12, at: AT, training: expect.objectContaining({ sport: "run", distanceKm: 6 }) },
		]);
	});

	it("a change that cannot be made (no such training, or a field it does not take) writes nothing", () => {
		expect(plan([{ do: "change", record: 9, field: "reps", value: 12, words: "12 reps", unsure: false }])).toEqual({ writes: [], extra: false });
		expect(plan([{ do: "change", record: 2, field: "reps", value: 12, words: "12 reps", unsure: false }])).toEqual({ writes: [], extra: false });
	});

	it("a removal is written, and an unsure removal is held as a confirmation", () => {
		expect(plan([{ do: "remove", record: 2, unsure: false }]).writes).toEqual([{ do: "remove", id: 12, at: AT }]);
		expect(plan([{ do: "remove", record: 2, unsure: true }]).question).toMatchObject({ kind: "confirm", write: { do: "remove" } });
	});

	it("a removal of a training that was not shown writes nothing", () => {
		expect(plan([{ do: "remove", record: 7, unsure: false }])).toEqual({ writes: [], extra: false });
	});

	it("every sure store of a message is written: a run and a lift are two trainings, and neither is said as not logged", () => {
		const lift: Log = { ...log({ sport: "strength", sets: [{ exercise: "pull ups", reps: 10 }] }), words: "pull ups 10" };
		expect(plan([log({ distanceKm: 5 }), lift])).toEqual({
			writes: [
				{ do: "store", at: AT, training: expect.objectContaining({ distanceKm: 5 }) },
				{ do: "store", at: AT, training: expect.objectContaining({ sport: "strength" }) },
			],
			extra: false,
		});
		expect(plan([log({ distanceKm: 5 }), log({ distanceKm: 3 })]).writes).toHaveLength(2);
		expect(plan([log({ distanceKm: 5 }), log({ distanceKm: 3 })])).not.toHaveProperty("question");
	});

	it("a second question is said as not logged, and the first one is held", () => {
		const first = plan([log({ unsure: true }), log({ unsure: true, distanceKm: 3 })]);
		expect(first).toMatchObject({ writes: [], extra: true, question: { kind: "confirm" } });
		expect(first.question).toMatchObject({ write: { do: "store", training: { sport: "run" } } });
	});

	it("a sure store is written next to a held question: the question waits, and the store is made now", () => {
		expect(plan([log({ distanceKm: 5 }), log({ unsure: true, distanceKm: 3 })])).toEqual({
			writes: [{ do: "store", at: AT, training: expect.objectContaining({ distanceKm: 5 }) }],
			question: { kind: "confirm", write: { do: "store", at: AT, training: expect.objectContaining({ distanceKm: 3 }) } },
			extra: false,
		});
		expect(plan([log({ distanceKm: 5 }), { do: "ask", ask: "unit", amount: 10, sport: "run", words: "ran 10", base: log() }])).toMatchObject({
			writes: [{ do: "store" }],
			question: { kind: "unit" },
			extra: false,
		});
	});

	it("a held removal next to a stored training is asked as usual", () => {
		expect(plan([log({ distanceKm: 5 }), { do: "remove", record: 2, unsure: true }])).toMatchObject({ question: { kind: "confirm" }, extra: false });
	});
});
