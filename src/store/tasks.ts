import type { DatabaseSync } from "node:sqlite";
import { transaction } from "./transaction.ts";
import { type Row, text } from "./rows.ts";

export interface StepKey {
	task: string;
	step: string;
}

/** Records a task and its plan. */
export function createTask(db: DatabaseSync, task: { id: string; plan: unknown; at: string }): void {
	db.prepare("INSERT INTO tasks (id, plan, created_at) VALUES (?, ?, ?)").run(task.id, JSON.stringify(task.plan ?? null), task.at);
}

/**
 * Saves a step's result and the records `write` makes, in one transaction. A step that was saved already is left alone:
 * `write` doesn't run again, so a step that runs again after a crash writes nothing twice. Returns false in that case.
 */
export function saveStep(
	db: DatabaseSync,
	key: StepKey,
	result: unknown,
	write: (db: DatabaseSync) => void,
	at: string,
): boolean {
	return transaction(db, () => {
		if (stepResult(db, key) !== undefined) return false;
		write(db);
		db.prepare("INSERT INTO steps (task_id, step, result, saved_at) VALUES (?, ?, ?, ?)").run(
			key.task,
			key.step,
			JSON.stringify(result ?? null),
			at,
		);
		return true;
	});
}

/** A saved step's result, or undefined if the step hasn't been saved. */
export function stepResult(db: DatabaseSync, key: StepKey): { result: unknown } | undefined {
	const row: Row | undefined = db.prepare("SELECT result FROM steps WHERE task_id = ? AND step = ?").get(key.task, key.step);
	if (row === undefined) return undefined;
	const result: unknown = JSON.parse(text(row, "result"));
	return { result };
}

/** The kind label a task was started as, such as "weight@1", or undefined when its plan names none (ticket 43). */
export function kindOfTask(db: DatabaseSync, task: string): string | undefined {
	const row: Row | undefined = db.prepare("SELECT plan FROM tasks WHERE id = ?").get(task);
	if (row === undefined) return undefined;
	const plan = JSON.parse(text(row, "plan")) as { kind?: unknown } | null;
	return typeof plan?.kind === "string" ? plan.kind : undefined;
}
