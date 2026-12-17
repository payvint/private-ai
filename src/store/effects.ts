/**
 * The effects a step made (ticket 41). Each is keyed by its task, its step and its number in the step, so a step that runs again
 * after a crash finds the effects it made and skips them. A result is what the effect gave back: the kilograms of a stored
 * weight, or the number of a started task.
 */
import type { DatabaseSync } from "node:sqlite";
import { text, type Row } from "./rows.ts";

export interface EffectRecord {
	kind: string;
	result: string | null;
}

export interface EffectKey {
	task: string;
	step: string;
	n: number;
}

/** The effect recorded under a key, or undefined when it has not happened. */
export function findEffect(db: DatabaseSync, key: EffectKey): EffectRecord | undefined {
	const row = db
		.prepare("SELECT kind, result FROM effects WHERE task_id = ? AND step_id = ? AND n = ?")
		.get(key.task, key.step, key.n) as Row | undefined;
	if (row === undefined) return undefined;
	return { kind: text(row, "kind"), result: row.result === null ? null : text(row, "result") };
}

/** Records an effect that has just happened. */
export function recordEffect(db: DatabaseSync, effect: EffectKey & { kind: string; result: string | null; at: string }): void {
	db.prepare("INSERT INTO effects (task_id, step_id, n, kind, result, at) VALUES (?, ?, ?, ?, ?, ?)").run(
		effect.task,
		effect.step,
		effect.n,
		effect.kind,
		effect.result,
		effect.at,
	);
}
