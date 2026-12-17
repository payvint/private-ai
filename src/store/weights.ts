/**
 * The weights you logged (architecture, section 11). A weight carries the task that stored it, so a step that runs again after
 * a crash does not store it twice.
 */
import type { DatabaseSync } from "node:sqlite";
import { number, text } from "./rows.ts";

export interface WeightRow {
	at: string;
	kg: number;
}

/** Stores a weight, once per task. A second call for the same task stores nothing. */
export function recordWeight(db: DatabaseSync, weight: { task: string; at: string; kg: number }): void {
	db.prepare(
		"INSERT INTO weights (measured_at, kg, task_id) SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM weights WHERE task_id = ?)",
	).run(weight.at, weight.kg, weight.task, weight.task);
}

/** The weights measured at or after `since`, oldest first. */
export function weightsSince(db: DatabaseSync, since: string): WeightRow[] {
	return db
		.prepare("SELECT measured_at, kg FROM weights WHERE measured_at >= ? ORDER BY measured_at, id")
		.all(since)
		.map((row) => ({ at: text(row, "measured_at"), kg: number(row, "kg") }));
}
