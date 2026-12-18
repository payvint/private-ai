/**
 * The weights you logged (architecture, section 11). A weight carries the task that stored it, so a step that runs again after
 * a crash does not store it twice. A correction never edits a row: the task that made it is written as the row's replacement
 * (superseded_by), and the trend reads only rows nobody superseded (ticket 43).
 */
import type { DatabaseSync } from "node:sqlite";
import { number, type Row, text } from "./rows.ts";

export interface WeightRow {
	at: string;
	kg: number;
}

/** One stored weight: its time, kilograms, the task that stored it, and the task that replaced it when there is one. */
export interface StoredWeight {
	at: string;
	kg: number;
	supersededBy?: string;
}

/** Stores a weight, once per task. A second call for the same task stores nothing. */
export function recordWeight(db: DatabaseSync, weight: { task: string; at: string; kg: number }): void {
	db.prepare(
		"INSERT INTO weights (measured_at, kg, task_id) SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM weights WHERE task_id = ?)",
	).run(weight.at, weight.kg, weight.task, weight.task);
}

/** The weights not superseded, measured at or after `since`, oldest first. */
export function weightsSince(db: DatabaseSync, since: string): WeightRow[] {
	return db
		.prepare("SELECT measured_at, kg FROM weights WHERE measured_at >= ? AND superseded_by IS NULL ORDER BY measured_at, id")
		.all(since)
		.map((row) => ({ at: text(row, "measured_at"), kg: number(row, "kg") }));
}

/** The weight a task stored, or undefined when the task stored none (or a removal, or a change that wrote nothing, has no row). */
export function weightRowOf(db: DatabaseSync, task: string): StoredWeight | undefined {
	const row = db.prepare("SELECT measured_at, kg, superseded_by FROM weights WHERE task_id = ?").get(task) as Row | undefined;
	if (row === undefined) return undefined;
	const weight: StoredWeight = { at: text(row, "measured_at"), kg: number(row, "kg") };
	return row.superseded_by === null ? weight : { ...weight, supersededBy: text(row, "superseded_by") };
}

/** True when a task removed a weight: some row names it as its replacement, and the task stored no row of its own. */
export function removedBy(db: DatabaseSync, task: string): boolean {
	return db.prepare("SELECT 1 FROM weights WHERE superseded_by = ?").get(task) !== undefined;
}

/** The task whose row is current in a chain that starts at `task`'s row. Undefined when a removal ended the chain. */
function currentRowTask(db: DatabaseSync, task: string): string | undefined {
	const seen = new Set<string>();
	let at: string | undefined = task;
	while (at !== undefined && !seen.has(at)) {
		seen.add(at);
		const row = weightRowOf(db, at);
		if (row === undefined) return undefined;
		if (row.supersededBy === undefined) return at;
		at = row.supersededBy;
	}
	return undefined;
}

/**
 * Supersedes the current weight of the chain that starts at `rowTask`'s row with `by`, the task that changes it. A replacement is
 * stored as `by`'s own row, with the time the old row had. The chain is walked again here, so a change that came in meanwhile is
 * replaced in turn: two corrections never leave two current rows. Returns false, and writes nothing, when a removal ended the chain.
 */
export function supersedeRow(db: DatabaseSync, change: { by: string; rowTask: string; replacement?: { kg: number; at: string } }): boolean {
	const current = currentRowTask(db, change.rowTask);
	if (current === undefined) return false;
	db.prepare("UPDATE weights SET superseded_by = ? WHERE task_id = ? AND superseded_by IS NULL").run(change.by, current);
	if (change.replacement !== undefined) {
		db.prepare("INSERT INTO weights (measured_at, kg, task_id) VALUES (?, ?, ?)").run(change.replacement.at, change.replacement.kg, change.by);
	}
	return true;
}

/** The current weights (not superseded), newest first, at most `limit`: each with its kilograms, its time, and the task of its row. */
export function recentWeights(db: DatabaseSync, limit: number): Array<{ at: string; kg: number; task: string }> {
	return db
		.prepare("SELECT measured_at, kg, task_id FROM weights WHERE superseded_by IS NULL ORDER BY measured_at DESC, id DESC LIMIT ?")
		.all(limit)
		.map((row) => ({ at: text(row, "measured_at"), kg: number(row, "kg"), task: text(row, "task_id") }));
}
