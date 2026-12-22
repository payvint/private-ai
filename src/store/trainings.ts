/**
 * The trainings you logged (ticket 17): a run, a ride, or the exercises of a lift, with their sets. A task can log several (a run and a
 * lift in one message), numbered within the task. A change never edits a training: the task that makes it is written as the old
 * training's replacement, and only trainings nobody superseded are read. An exercise is one row per key, so "pull ups", "Pull-ups" and
 * "pullups" are one exercise.
 */
import type { DatabaseSync } from "node:sqlite";
import { exerciseKey } from "../workflows/training/log/hints.ts";
import { number, type Row, text } from "./rows.ts";
import { transaction } from "./transaction.ts";

/** One set of a training: its exercise by the name you wrote, and what the set was (reps, kilograms, or seconds for a hold). */
export interface TrainingSet {
	exercise: string;
	reps?: number;
	kg?: number;
	seconds?: number;
}

/** A training: its sport (strength, or a sport word's sport), its values, the words it was read from, and its sets. */
export interface Training {
	sport: string;
	distanceKm?: number;
	seconds?: number;
	hr?: number;
	felt?: string;
	words: string;
	sets: TrainingSet[];
}

/** A stored training: its id, when it was done, and the task that changed or removed it when one did. */
export type StoredTraining = Training & { id: number; at: string; supersededBy?: string };

/** A current training, with its id and the task that stored it. */
export type CurrentTraining = Training & { id: number; task: string; at: string };

/** One set of an exercise's history, with the task and the time of its training. */
export interface ExerciseSet {
	task: string;
	at: string;
	set: TrainingSet;
}

export { exerciseKey };

function nullable(row: Row, column: string): number | null {
	return row[column] === null ? null : number(row, column);
}

/** The optional values of a row, with the ones that are missing left out. */
function valuesOf(row: Row): Omit<Training, "sets"> {
	const distance = nullable(row, "distance_km");
	const seconds = nullable(row, "seconds");
	const hr = nullable(row, "hr");
	const felt = row.felt === null ? undefined : text(row, "felt");
	return {
		sport: text(row, "sport"),
		words: text(row, "words"),
		...(distance === null ? {} : { distanceKm: distance }),
		...(seconds === null ? {} : { seconds }),
		...(hr === null ? {} : { hr }),
		...(felt === undefined ? {} : { felt }),
	};
}

/** The sets of a training, in their number order, with the names of their exercises. */
function setsOf(db: DatabaseSync, trainingId: number): TrainingSet[] {
	return db
		.prepare(
			"SELECT exercises.name, training_sets.reps, training_sets.kg, training_sets.seconds FROM training_sets JOIN exercises ON exercises.id = training_sets.exercise_id WHERE training_sets.training_id = ? ORDER BY training_sets.n",
		)
		.all(trainingId)
		.map((row) => setOf(row));
}

function setOf(row: Row): TrainingSet {
	const reps = nullable(row, "reps");
	const kg = nullable(row, "kg");
	const seconds = nullable(row, "seconds");
	return {
		exercise: text(row, "name"),
		...(reps === null ? {} : { reps }),
		...(kg === null ? {} : { kg }),
		...(seconds === null ? {} : { seconds }),
	};
}

/** The id of an exercise by its key, added with the name as first written when it is new. */
function exerciseId(db: DatabaseSync, name: string): number {
	const key = exerciseKey(name);
	db.prepare("INSERT INTO exercises (key, name) VALUES (?, ?) ON CONFLICT (key) DO NOTHING").run(key, name.trim());
	return number(db.prepare("SELECT id FROM exercises WHERE key = ?").get(key), "id");
}

/** A value as the database keeps it: a missing one is NULL. */
function nullOf<T>(value: T | undefined): T | null {
	return value ?? null;
}

/**
 * Stores a training of a task, as the task's next one (numbered within the task), without a transaction of its own: a caller that is in
 * one (an effect) uses this. Returns the training's id. A task can log several trainings: a run and a lift in one message.
 */
export function insertTraining(db: DatabaseSync, input: { task: string; at: string; training: Training }): number {
	const { training } = input;
	const n = number(db.prepare("SELECT COALESCE(MAX(n), 0) + 1 AS n FROM trainings WHERE task_id = ?").get(input.task), "n");
	const inserted = db
		.prepare("INSERT INTO trainings (task_id, n, done_at, sport, distance_km, seconds, hr, felt, words) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
		.run(input.task, n, input.at, training.sport, nullOf(training.distanceKm), nullOf(training.seconds), nullOf(training.hr), nullOf(training.felt), training.words);
	const trainingId = Number(inserted.lastInsertRowid);
	const insert = db.prepare("INSERT INTO training_sets (training_id, n, exercise_id, reps, kg, seconds) VALUES (?, ?, ?, ?, ?, ?)");
	for (const [index, set] of training.sets.entries()) {
		insert.run(trainingId, index + 1, exerciseId(db, set.exercise), nullOf(set.reps), nullOf(set.kg), nullOf(set.seconds));
	}
	return trainingId;
}

/** Stores a training, in one transaction: the training, its sets and its exercises all or none. Returns its id. */
export function recordTraining(db: DatabaseSync, input: { task: string; at: string; training: Training }): number {
	return transaction(db, () => insertTraining(db, input));
}

/** The trainings a task stored, in the order it stored them, each with its id and, when one changed or removed it, that task. */
export function trainingsOf(db: DatabaseSync, task: string): StoredTraining[] {
	return db
		.prepare("SELECT * FROM trainings WHERE task_id = ? ORDER BY n")
		.all(task)
		.map((row) => storedOf(db, row));
}

function storedOf(db: DatabaseSync, row: Row): StoredTraining {
	const id = number(row, "id");
	const training = { ...valuesOf(row), id, sets: setsOf(db, id), at: text(row, "done_at") };
	return row.superseded_by === null ? training : { ...training, supersededBy: text(row, "superseded_by") };
}

/** The id of the current training of the chain that starts at `id`: undefined when there is no such training, or a removal ended the chain. */
function currentRowOf(db: DatabaseSync, id: number): number | undefined {
	const seen = new Set<number>();
	let at = id;
	while (!seen.has(at)) {
		seen.add(at);
		const row = db.prepare("SELECT superseded_by, replaced_by FROM trainings WHERE id = ?").get(at) as Row | undefined;
		if (row === undefined) return undefined;
		if (row.replaced_by !== null) {
			at = number(row, "replaced_by");
			continue;
		}
		return row.superseded_by === null ? at : undefined;
	}
	return undefined;
}

/**
 * Supersedes the training `id` with `by`, the task that changes or removes it. The chain of replacements is walked from `id` to the
 * current training first, so a change that came in meanwhile is replaced in turn. A replacement is stored as `by`'s own next training, at
 * the time the old one had, and the old row names it (replaced_by). Returns false, and writes nothing, when `id` is not a training or a
 * removal ended its chain. Callers that need atomicity wrap it in a transaction.
 */
export function supersedeTraining(db: DatabaseSync, change: { by: string; id: number; replacement?: { at: string; training: Training } }): boolean {
	const current = currentRowOf(db, change.id);
	if (current === undefined) return false;
	db.prepare("UPDATE trainings SET superseded_by = ? WHERE id = ?").run(change.by, current);
	if (change.replacement !== undefined) {
		const replacedBy = insertTraining(db, { task: change.by, at: change.replacement.at, training: change.replacement.training });
		db.prepare("UPDATE trainings SET replaced_by = ? WHERE id = ?").run(replacedBy, current);
	}
	return true;
}

/** The trainings nobody superseded, newest first by the time done (then by the order stored), at most `limit`, with their sets. */
export function currentTrainings(db: DatabaseSync, limit: number): CurrentTraining[] {
	return db
		.prepare("SELECT * FROM trainings WHERE superseded_by IS NULL ORDER BY done_at DESC, id DESC LIMIT ?")
		.all(limit)
		.map((row) => currentOf(db, row));
}

/** The trainings nobody superseded that were done at or after `since`, oldest first. */
export function trainingsSince(db: DatabaseSync, since: string): CurrentTraining[] {
	return db
		.prepare("SELECT * FROM trainings WHERE superseded_by IS NULL AND done_at >= ? ORDER BY done_at, id")
		.all(since)
		.map((row) => currentOf(db, row));
}

function currentOf(db: DatabaseSync, row: Row): CurrentTraining {
	const id = number(row, "id");
	return { ...valuesOf(row), id, sets: setsOf(db, id), task: text(row, "task_id"), at: text(row, "done_at") };
}

/** The current sets of an exercise, by its key, oldest first, each with the task and the time of its training. */
export function exerciseHistory(db: DatabaseSync, name: string): ExerciseSet[] {
	return db
		.prepare(
			"SELECT trainings.task_id, trainings.done_at, exercises.name, training_sets.reps, training_sets.kg, training_sets.seconds FROM training_sets JOIN trainings ON trainings.id = training_sets.training_id JOIN exercises ON exercises.id = training_sets.exercise_id WHERE exercises.key = ? AND trainings.superseded_by IS NULL ORDER BY trainings.done_at, trainings.id, training_sets.n",
		)
		.all(exerciseKey(name))
		.map((row) => ({ task: text(row, "task_id"), at: text(row, "done_at"), set: setOf(row) }));
}
