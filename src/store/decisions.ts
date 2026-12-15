/**
 * The intake's decisions (ADR 7): each binding, each reading, and each place where the model overruled code. The nightly
 * report counts them. A decision holds codes, kinds and IDs, never the words of your message.
 */
import type { DatabaseSync } from "node:sqlite";

export type DecisionKind = "binding" | "reading" | "overrule";

export function recordDecision(db: DatabaseSync, decision: { kind: DecisionKind; task?: string; detail: unknown; at: string }): number {
	const result = db
		.prepare("INSERT INTO decisions (kind, task_id, detail, at) VALUES (?, ?, ?, ?)")
		.run(decision.kind, decision.task ?? null, JSON.stringify(decision.detail), decision.at);
	return Number(result.lastInsertRowid);
}

/** The newest reading decision of a task, as its detail, or undefined. */
export function lastReading(db: DatabaseSync, task: string): unknown {
	const row = db
		.prepare("SELECT detail FROM decisions WHERE kind = 'reading' AND task_id = ? ORDER BY id DESC LIMIT 1")
		.get(task);
	return row === undefined ? undefined : JSON.parse(String(row.detail)) as unknown;
}
