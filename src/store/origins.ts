/**
 * Which task each message belongs to (architecture, section 10). A message that starts a task is its origin; a message the
 * service sends for a task is a reply. A reply to any of them adds to that task, so each mapping is kept here.
 */
import type { DatabaseSync } from "node:sqlite";
import { text } from "./rows.ts";

export interface MessageLink {
	chatId: number;
	messageId: number;
	task: string;
	role: "origin" | "reply" | "ask";
	/** The kind of task, for an origin. Used to find the last log task within a window. */
	kind?: string;
	at: string;
}

/**
 * Records that a message belongs to a task. An origin or a reply is a message the task's user sees as its own. An ask is the
 * message a reading task read: it is kept only to reply to the task's questions, so a reply to it does not join the task.
 */
export function recordMessage(db: DatabaseSync, link: MessageLink): void {
	db.prepare(
		"INSERT INTO task_messages (chat_id, message_id, task_id, role, kind, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
	).run(link.chatId, link.messageId, link.task, link.role, link.kind ?? null, link.at);
}

/** The tasks a message belongs to, oldest first. Empty when the message belongs to none, and for a null message ID (NULL matches no row). */
export function tasksOfMessage(db: DatabaseSync, chatId: number, messageId: number | null): string[] {
	const rows = db
		.prepare("SELECT task_id FROM task_messages WHERE chat_id = ? AND message_id = ? AND role <> 'ask' ORDER BY at, rowid")
		.all(chatId, messageId);
	return rows.map((row) => text(row, "task_id"));
}

/**
 * The message a task answers, as a chat and a message ID: the message that started it, or the message a reading task read.
 * Undefined when the task has none.
 */
export function originOf(db: DatabaseSync, task: string): { chatId: number; messageId: number } | undefined {
	const row = db
		.prepare("SELECT chat_id, message_id FROM task_messages WHERE task_id = ? AND role IN ('origin', 'ask') ORDER BY at LIMIT 1")
		.get(task);
	if (row === undefined) return undefined;
	return { chatId: Number(row.chat_id), messageId: Number(row.message_id) };
}

/** The newest task of one of the given kinds whose origin is at or after `since`, or undefined. */
export function recentTaskOfKind(db: DatabaseSync, since: string, kinds: readonly string[]): string | undefined {
	if (kinds.length === 0) return undefined;
	const marks = kinds.map(() => "?").join(", ");
	const row = db
		.prepare(`SELECT task_id FROM task_messages WHERE role = 'origin' AND at >= ? AND kind IN (${marks}) ORDER BY at DESC, rowid DESC LIMIT 1`)
		.get(since, ...kinds);
	return row === undefined ? undefined : text(row, "task_id");
}
