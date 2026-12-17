/**
 * The store's questions (ticket 08): each question a task asks is recorded here before the task sleeps, and an answer is
 * recorded once. A question's task must already have a row in the tasks table (its foreign key), which the workflow that
 * starts the task creates.
 */
import type { DatabaseSync } from "node:sqlite";
import type { QuestionLog, TaskRef } from "../core/runtime/types.ts";
import { number, text } from "./rows.ts";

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

/** How many questions a task has asked, answered or not. A phase after a question uses it to tell its visits apart. */
export function questionsAsked(db: DatabaseSync, task: TaskRef): number {
	return number(db.prepare("SELECT COUNT(*) AS n FROM questions WHERE task_id = ?").get(String(task)), "n");
}

/** How many questions of a task are still open (asked, not answered). */
export function openQuestions(db: DatabaseSync, task: TaskRef): number {
	return number(
		db.prepare("SELECT COUNT(*) AS n FROM questions WHERE task_id = ? AND answered_at IS NULL").get(String(task)),
		"n",
	);
}

/** The newest question still open that was sent to you in a chat (it has a Telegram message there), or undefined. */
export function openQuestionOf(db: DatabaseSync, chatId: number): OpenQuestion | undefined {
	const row = db
		.prepare(
			`SELECT q.id, q.task_id, q.question, q.choices FROM questions q
			 WHERE q.answered_at IS NULL
			   AND EXISTS (SELECT 1 FROM telegram_messages m WHERE m.question_id = q.id AND m.role = 'question' AND m.chat_id = ?)
			 ORDER BY q.id DESC LIMIT 1`,
		)
		.get(chatId);
	if (row === undefined) return undefined;
	const choices = row.choices === null ? [] : (JSON.parse(text(row, "choices")) as string[]);
	return { id: number(row, "id"), task: text(row, "task_id"), question: text(row, "question"), choices };
}

/** A question still open, as the router reads it: its number, its task, its text and the choices it offers. */
export interface OpenQuestion {
	id: number;
	task: string;
	question: string;
	choices: string[];
}

/** The questions still open that no Telegram message carries yet, oldest first. */
export function unsentQuestions(db: DatabaseSync): { id: number; task: string }[] {
	const rows = db
		.prepare(
			`SELECT q.id, q.task_id FROM questions q
			 WHERE q.answered_at IS NULL
			   AND NOT EXISTS (SELECT 1 FROM telegram_messages m WHERE m.question_id = q.id AND m.role = 'question')
			 ORDER BY q.id`,
		)
		.all();
	return rows.map((row) => ({ id: number(row, "id"), task: String(row.task_id) }));
}
