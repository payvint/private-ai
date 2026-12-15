/**
 * The notes sent while a task works (architecture, section 4; ticket 14). A note is recorded before it is sent, so a note is
 * never sent twice; a note whose send fails is released, so the next sweep tries again.
 */
import type { DatabaseSync } from "node:sqlite";
import { number, text } from "./rows.ts";

export type NoteKind = "working" | "blocked" | "resumed" | "outside";

export interface NoteRecord {
	task: string;
	kind: NoteKind;
	body: string;
	at: string;
}

/** Records a note before it is sent. Returns its id, to release it if the send fails. */
export function claimNote(db: DatabaseSync, note: NoteRecord): number {
	const result = db.prepare("INSERT INTO notes (task_id, kind, body, at) VALUES (?, ?, ?, ?)").run(note.task, note.kind, note.body, note.at);
	return Number(result.lastInsertRowid);
}

/** Removes a note whose send failed, so the next sweep sends it. */
export function releaseNote(db: DatabaseSync, id: number): void {
	db.prepare("DELETE FROM notes WHERE id = ?").run(id);
}

/** The task's latest note, or undefined when it has none. */
export function latestNote(db: DatabaseSync, task: string): { kind: NoteKind; at: string } | undefined {
	const row = db.prepare("SELECT kind, at FROM notes WHERE task_id = ? ORDER BY id DESC LIMIT 1").get(task);
	return row === undefined ? undefined : { kind: text(row, "kind") as NoteKind, at: text(row, "at") };
}

/** Whether the task has a note of this kind. */
export function hasNote(db: DatabaseSync, task: string, kind: NoteKind): boolean {
	return db.prepare("SELECT 1 FROM notes WHERE task_id = ? AND kind = ?").get(task, kind) !== undefined;
}

/** When the task's latest answer came, or undefined when no question of it has been answered. */
export function answeredAt(db: DatabaseSync, task: string): string | undefined {
	const row = db.prepare("SELECT MAX(answered_at) AS at FROM questions WHERE task_id = ?").get(task);
	return row === undefined || row.at === null ? undefined : text(row, "at");
}

/** Whether a question of the task is still unanswered. */
export function hasOpenQuestion(db: DatabaseSync, task: string): boolean {
	return db.prepare("SELECT 1 FROM questions WHERE task_id = ? AND answered_at IS NULL").get(task) !== undefined;
}

/** Whether the service has replied for the task. A note is not a reply, so notes do not count. */
export function hasReply(db: DatabaseSync, task: string): boolean {
	return db.prepare("SELECT 1 FROM task_messages WHERE task_id = ? AND role = 'reply'").get(task) !== undefined;
}

/** The message a task started from, and when it started. Undefined for a task with no message, such as a scheduled job. */
export function anchorOf(db: DatabaseSync, task: string): { chatId: number; messageId: number; at: string } | undefined {
	const row = db
		.prepare("SELECT chat_id, message_id, at FROM task_messages WHERE task_id = ? AND role IN ('origin', 'ask') ORDER BY at LIMIT 1")
		.get(task);
	if (row === undefined) return undefined;
	return { chatId: number(row, "chat_id"), messageId: number(row, "message_id"), at: text(row, "at") };
}
