/**
 * The store's questions (ticket 08): each question a task asks is recorded here before the task sleeps, and an answer is
 * recorded once. A question's task must already have a row in the tasks table (its foreign key), which the workflow that
 * starts the task creates.
 */
import type { DatabaseSync } from "node:sqlite";
import type { QuestionLog, TaskRef } from "../core/runtime/types.ts";
import { number } from "./rows.ts";

export function questionLog(db: DatabaseSync): QuestionLog {
	return {
		asked(task: TaskRef, step: string, question: string, at: string, choices?: readonly string[]): number {
			const open = db
				.prepare("SELECT id FROM questions WHERE task_id = ? AND step = ? AND answered_at IS NULL ORDER BY id LIMIT 1")
				.get(String(task), step);
			if (open !== undefined) return number(open, "id");
			const result = db
				.prepare("INSERT INTO questions (task_id, step, question, asked_at, choices) VALUES (?, ?, ?, ?, ?)")
				.run(String(task), step, question, at, choices === undefined ? null : JSON.stringify(choices));
			return Number(result.lastInsertRowid);
		},
		answered(task: TaskRef, id: number, text: string, at: string): boolean {
			const result = db
				.prepare("UPDATE questions SET answer = ?, answered_at = ? WHERE id = ? AND task_id = ? AND answered_at IS NULL")
				.run(text, at, id, String(task));
			return Number(result.changes) === 1;
		},
	};
}

/** How many questions of a task are still open (asked, not answered). */
export function openQuestions(db: DatabaseSync, task: TaskRef): number {
	return number(
		db.prepare("SELECT COUNT(*) AS n FROM questions WHERE task_id = ? AND answered_at IS NULL").get(String(task)),
		"n",
	);
}
