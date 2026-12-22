import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	currentTrainings,
	exerciseHistory,
	exerciseKey,
	insertTraining,
	recordTraining,
	supersedeTraining,
	trainingsOf,
	trainingsSince,
} from "../../src/store/trainings.ts";
import { createTask } from "../../src/store/tasks.ts";
import { testDatabase } from "../channels/telegram/fakes.ts";

const pullUps = { exercise: "pull ups", reps: 10 };
const run5 = { sport: "run", words: "ran 5 km", sets: [], distanceKm: 5 };
const AT = "2026-12-16T12:00:00.000Z";

describe("the exercise key: one exercise for one name, whatever the spelling (ticket 17)", () => {
	it("letters and digits only, lower case, and a plural made singular", () => {
		expect(exerciseKey("pull ups")).toBe("pullup");
		expect(exerciseKey("Pull-ups")).toBe("pullup");
		expect(exerciseKey("pullups")).toBe("pullup");
		expect(exerciseKey("Bench Press")).toBe("benchpress");
		expect(exerciseKey("glass")).toBe("glass");
	});
});

describe("the trainings you logged: a task can log several, a change supersedes one by its id (ticket 17, round C)", () => {
	let scratch: ReturnType<typeof testDatabase>;
	let db: ReturnType<typeof testDatabase>["db"];

	beforeEach(() => {
		scratch = testDatabase();
		db = scratch.db;
		for (const id of ["t1", "t2", "t3", "t4"]) createTask(db, { id, plan: {}, at: "2026-12-16T09:00:00.000Z" });
	});

	afterEach(() => {
		scratch.remove();
	});

	const count = (table: string) => Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n);

	it("one message can store a run and a lift: the task has two trainings, numbered 1 and 2, each with its own id", () => {
		const first = insertTraining(db, { task: "t1", at: AT, training: run5 });
		const second = insertTraining(db, { task: "t1", at: AT, training: { sport: "strength", words: "pull ups 10, 10, 10", sets: [pullUps, pullUps, pullUps] } });
		expect(second).not.toBe(first);
		expect(trainingsOf(db, "t1").map((row) => [row.id, row.sport, row.sets.length])).toEqual([
			[first, "run", 0],
			[second, "strength", 3],
		]);
		expect(db.prepare("SELECT n FROM trainings WHERE task_id = 't1' ORDER BY n").all().map((row) => row.n)).toEqual([1, 2]);
	});

	it("a training is numbered within its task, its sets from 1, and an exercise is stored once by its key", () => {
		const training = {
			sport: "strength",
			words: "pull ups 10, 10",
			sets: [pullUps, { exercise: "Pull-ups", reps: 10 }, { exercise: "squats", reps: 5, kg: 60 }],
		};
		recordTraining(db, { task: "t1", at: AT, training });
		recordTraining(db, { task: "t2", at: "2026-12-16T13:00:00.000Z", training: run5 });
		expect(count("trainings")).toBe(2);
		expect(count("exercises")).toBe(2);
		expect(count("training_sets")).toBe(3);
		expect(db.prepare("SELECT name FROM exercises WHERE key = 'pullup'").get()?.name).toBe("pull ups");
		expect(db.prepare("SELECT n FROM training_sets WHERE training_id = (SELECT id FROM trainings WHERE task_id = 't1') ORDER BY n").all().map((row) => row.n)).toEqual([1, 2, 3]);
	});

	it("a training reads back with its sets, its exercise names and its values", () => {
		recordTraining(db, {
			task: "t1",
			at: AT,
			training: { sport: "run", words: "easy run", sets: [], distanceKm: 10, seconds: 3300, hr: 142, felt: "easy" },
		});
		expect(trainingsOf(db, "t1")).toEqual([
			{ id: expect.any(Number), at: AT, sport: "run", words: "easy run", sets: [], distanceKm: 10, seconds: 3300, hr: 142, felt: "easy" },
		]);
	});

	it("a training with a missing value reads back with that value left out", () => {
		recordTraining(db, { task: "t1", at: AT, training: { sport: "strength", words: "plank", sets: [{ exercise: "plank", seconds: 60 }] } });
		const [stored] = trainingsOf(db, "t1");
		expect(stored).toMatchObject({ sport: "strength", words: "plank", sets: [{ exercise: "plank", seconds: 60 }] });
		expect(stored).not.toHaveProperty("distanceKm");
		expect(stored).not.toHaveProperty("seconds");
		expect(stored).not.toHaveProperty("hr");
		expect(stored).not.toHaveProperty("felt");
	});

	it("a change of the second training of a task changes only that one, and the first stays current", () => {
		const first = insertTraining(db, { task: "t1", at: AT, training: run5 });
		const second = insertTraining(db, { task: "t1", at: AT, training: { sport: "strength", words: "pull ups 10", sets: [pullUps] } });
		expect(supersedeTraining(db, { by: "t2", id: second, replacement: { at: AT, training: { sport: "strength", words: "pull ups 12", sets: [{ exercise: "pull ups", reps: 12 }] } } })).toBe(true);
		const current = currentTrainings(db, 10);
		expect(current.map((row) => [row.task, row.sport, row.sets.map((set) => set.reps)])).toEqual([
			["t2", "strength", [12]],
			["t1", "run", []],
		]);
		expect(trainingsOf(db, "t1")[0]?.supersededBy).toBeUndefined();
		expect(trainingsOf(db, "t1").map((row) => [row.id, row.supersededBy])).toEqual([
			[first, undefined],
			[second, "t2"],
		]);
	});

	it("the replacement is stored as the changing task's own next training, at the time the old one had", () => {
		const id = insertTraining(db, { task: "t1", at: AT, training: run5 });
		supersedeTraining(db, { by: "t2", id, replacement: { at: "2026-12-14T12:00:00.000Z", training: { ...run5, distanceKm: 6 } } });
		expect(trainingsOf(db, "t2").map((row) => [row.at, row.distanceKm])).toEqual([["2026-12-14T12:00:00.000Z", 6]]);
	});

	it("a removal names the removing task on the training, and a later change of that training is refused", () => {
		const id = insertTraining(db, { task: "t1", at: AT, training: run5 });
		expect(supersedeTraining(db, { by: "t2", id })).toBe(true);
		expect(trainingsOf(db, "t1")[0]?.supersededBy).toBe("t2");
		expect(currentTrainings(db, 10)).toEqual([]);
		expect(supersedeTraining(db, { by: "t3", id, replacement: { at: AT, training: run5 } })).toBe(false);
		expect(trainingsOf(db, "t3")).toEqual([]);
	});

	it("a change of a training that a change already replaced walks the chain to the current one", () => {
		const id = insertTraining(db, { task: "t1", at: AT, training: run5 });
		supersedeTraining(db, { by: "t2", id, replacement: { at: AT, training: { ...run5, distanceKm: 6 } } });
		expect(supersedeTraining(db, { by: "t3", id, replacement: { at: AT, training: { ...run5, distanceKm: 7 } } })).toBe(true);
		expect(trainingsOf(db, "t2")[0]?.supersededBy).toBe("t3");
		expect(currentTrainings(db, 10).map((row) => [row.task, row.distanceKm])).toEqual([["t3", 7]]);
	});

	it("the current trainings are newest first, with their ids and sets, and at most the limit", () => {
		recordTraining(db, { task: "t1", at: "2026-12-14T12:00:00.000Z", training: { sport: "strength", words: "a", sets: [pullUps] } });
		recordTraining(db, { task: "t2", at: "2026-12-16T12:00:00.000Z", training: run5 });
		recordTraining(db, { task: "t3", at: "2026-12-15T12:00:00.000Z", training: { sport: "strength", words: "c", sets: [pullUps, pullUps] } });
		expect(currentTrainings(db, 2).map((row) => [row.task, row.sets.length, typeof row.id])).toEqual([
			["t2", 0, "number"],
			["t3", 2, "number"],
		]);
		expect(currentTrainings(db, 10).map((row) => row.task)).toEqual(["t2", "t3", "t1"]);
	});

	it("the trainings since a time are the current ones from then on, oldest first", () => {
		recordTraining(db, { task: "t1", at: "2026-12-14T12:00:00.000Z", training: run5 });
		recordTraining(db, { task: "t2", at: "2026-12-16T12:00:00.000Z", training: { ...run5, distanceKm: 6 } });
		recordTraining(db, { task: "t3", at: "2026-12-15T12:00:00.000Z", training: { sport: "strength", words: "c", sets: [pullUps] } });
		expect(trainingsSince(db, "2026-12-15T00:00:00.000Z").map((row) => row.task)).toEqual(["t3", "t2"]);
	});

	it("the history of an exercise is its current sets by key, oldest first, with each training's time", () => {
		recordTraining(db, { task: "t1", at: "2026-12-14T12:00:00.000Z", training: { sport: "strength", words: "a", sets: [pullUps, { exercise: "squats", reps: 5 }] } });
		recordTraining(db, { task: "t2", at: "2026-12-16T12:00:00.000Z", training: { sport: "strength", words: "b", sets: [{ exercise: "Pull-ups", reps: 12 }] } });
		const old = insertTraining(db, { task: "t3", at: "2026-12-15T12:00:00.000Z", training: { sport: "strength", words: "c", sets: [{ exercise: "pullups", reps: 9 }] } });
		supersedeTraining(db, { by: "t4", id: old, replacement: { at: "2026-12-15T12:00:00.000Z", training: { sport: "strength", words: "d", sets: [{ exercise: "pull ups", reps: 8 }] } } });
		expect(exerciseHistory(db, "pull ups").map((row) => [row.at, row.set.reps])).toEqual([
			["2026-12-14T12:00:00.000Z", 10],
			["2026-12-15T12:00:00.000Z", 8],
			["2026-12-16T12:00:00.000Z", 12],
		]);
		expect(exerciseHistory(db, "nothing")).toEqual([]);
	});
});

describe("the store, edge cases (ticket 17): values read back, names, and the chains that end", () => {
	let scratch: ReturnType<typeof testDatabase>;
	let db: ReturnType<typeof testDatabase>["db"];

	beforeEach(() => {
		scratch = testDatabase();
		db = scratch.db;
		for (const id of ["t1", "t2", "t3"]) createTask(db, { id, plan: {}, at: "2026-12-16T09:00:00.000Z" });
	});

	afterEach(() => {
		scratch.remove();
	});

	it("a set reads back with its reps and its load, and a set without a load has none", () => {
		recordTraining(db, {
			task: "t1",
			at: AT,
			training: { sport: "strength", words: "x", sets: [{ exercise: "squats", reps: 5, kg: 60 }, { exercise: "squats", reps: 5 }] },
		});
		const [stored] = trainingsOf(db, "t1");
		expect(stored?.sets[0]).toEqual({ exercise: "squats", reps: 5, kg: 60 });
		expect(stored?.sets[1]).toEqual({ exercise: "squats", reps: 5 });
		expect(stored?.sets[1]).not.toHaveProperty("kg");
		expect(stored?.sets[1]).not.toHaveProperty("seconds");
	});

	it("an exercise is stored with its name trimmed", () => {
		recordTraining(db, { task: "t1", at: AT, training: { sport: "strength", words: "x", sets: [{ exercise: " Squats ", reps: 5 }] } });
		expect(db.prepare("SELECT name FROM exercises").get()?.name).toBe("Squats");
	});

	it("a change reports whether it superseded a training, and a training a removal ended takes no change", () => {
		const id = insertTraining(db, { task: "t1", at: AT, training: { sport: "strength", words: "a", sets: [pullUps] } });
		expect(supersedeTraining(db, { by: "t2", id })).toBe(true);
		expect(supersedeTraining(db, { by: "t3", id, replacement: { at: AT, training: run5 } })).toBe(false);
		expect(trainingsOf(db, "t3")).toEqual([]);
	});

	it("a change of a training id that does not exist is refused and writes nothing", () => {
		expect(supersedeTraining(db, { by: "t2", id: 999 })).toBe(false);
		expect(trainingsOf(db, "t2")).toEqual([]);
	});

	it("a training's id can be changed by its own task, once, and then it is superseded by itself", () => {
		const id = insertTraining(db, { task: "t1", at: AT, training: { sport: "strength", words: "a", sets: [pullUps] } });
		expect(supersedeTraining(db, { by: "t1", id })).toBe(true);
		expect(supersedeTraining(db, { by: "t2", id })).toBe(false);
		expect(currentTrainings(db, 10)).toEqual([]);
	});
});

describe("the store and the check use one exercise key (ticket 17 review)", () => {
	it("the key of a name is the same in the store and in the hints", async () => {
		const hints = await import("../../src/workflows/training/log/hints.ts");
		for (const name of ["pull ups", "Pull-ups", "pullups", "Bench Press", "glass"]) {
			expect(exerciseKey(name)).toBe(hints.exerciseKey(name));
		}
	});
});
