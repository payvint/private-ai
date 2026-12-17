/**
 * The outputs of a plan's steps (ticket 40). A step's outputs are saved once, so a step that runs again after a crash does not run
 * its op again, and later steps read the outputs from here.
 */
import type { DatabaseSync } from "node:sqlite";
import { text } from "./rows.ts";

export type StepOutputs = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** Saves a step's outputs. A step saved already keeps its first outputs. */
export function saveStepOutput(db: DatabaseSync, task: string, step: string, output: Record<string, unknown>, at: string): void {
	db.prepare("INSERT OR IGNORE INTO step_results (task_id, step_id, output, at) VALUES (?, ?, ?, ?)").run(
		task,
		step,
		JSON.stringify(output),
		at,
	);
}

/** The saved outputs of a task's steps, by step ID. */
export function stepOutputs(db: DatabaseSync, task: string): StepOutputs {
	const outputs: Record<string, Record<string, unknown>> = {};
	for (const row of db.prepare("SELECT step_id, output FROM step_results WHERE task_id = ?").all(task)) {
		outputs[text(row, "step_id")] = JSON.parse(text(row, "output")) as Record<string, unknown>;
	}
	return outputs;
}
