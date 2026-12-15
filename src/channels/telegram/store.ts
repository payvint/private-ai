/**
 * The channel's tables. Updates are saved with the offset that follows them, in one transaction, so a crash can't save one
 * without the other. An update is handled once it is marked; pending updates are handled in update-ID order.
 */
import type { DatabaseSync } from "node:sqlite";
import { number, text } from "../../store/rows.ts";
import { transaction } from "../../store/transaction.ts";

export interface NewRow {
	updateId: number;
	body: string;
	/** A row saved already handled keeps no work to do: the update is ignored, but its ID still moves the offset. */
	handled: boolean;
}

export interface PendingRow {
	updateId: number;
	body: string;
}

export type MessageRole = "question" | "comment";

export interface MessageLink {
	questionId: number;
	role: MessageRole;
}

export interface QuestionRow {
	task: number;
	question: string;
	choices: string[];
	answered: boolean;
}

/** The next update to ask Telegram for, or undefined before the first batch. */
export function nextOffset(db: DatabaseSync): number | undefined {
	const row = db.prepare("SELECT next_update FROM telegram_offset WHERE id = 1").get();
	return row === undefined ? undefined : number(row, "next_update");
}

/** Saves a batch and the offset after it, in one transaction. A repeated update ID is skipped. */
export function saveBatch(db: DatabaseSync, rows: readonly NewRow[], offset: number, at: string): void {
	transaction(db, () => {
		const insert = db.prepare(
			"INSERT OR IGNORE INTO telegram_updates (update_id, received_at, body, handled_at) VALUES (?, ?, ?, ?)",
		);
		for (const row of rows) insert.run(row.updateId, at, row.body, row.handled ? at : null);
		db.prepare(
			"INSERT INTO telegram_offset (id, next_update) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET next_update = excluded.next_update",
		).run(offset);
	});
}

/** The saved updates not yet handled, in update-ID order. */
export function pendingRows(db: DatabaseSync): PendingRow[] {
	const rows = db.prepare("SELECT update_id, body FROM telegram_updates WHERE handled_at IS NULL ORDER BY update_id").all();
	return rows.map((row) => ({ updateId: number(row, "update_id"), body: text(row, "body") }));
}

export function markHandled(db: DatabaseSync, updateId: number, at: string): void {
	db.prepare("UPDATE telegram_updates SET handled_at = ? WHERE update_id = ?").run(at, updateId);
}

/** Counts a failed attempt. At the cap the update is given up: marked handled, so it never blocks the ones after it. */
export function recordFailure(db: DatabaseSync, updateId: number, maxAttempts: number, at: string): "retry" | "gave_up" {
	db.prepare("UPDATE telegram_updates SET attempts = attempts + 1 WHERE update_id = ?").run(updateId);
	const row = db.prepare("SELECT attempts FROM telegram_updates WHERE update_id = ?").get(updateId);
	if (number(row, "attempts") < maxAttempts) return "retry";
	markHandled(db, updateId, at);
	return "gave_up";
}

/** Remembers which question a message of ours belongs to: the question itself, or a comment prompt for it. */
export function rememberMessage(db: DatabaseSync, chatId: number, messageId: number, questionId: number, role: MessageRole): void {
	db.prepare("INSERT OR REPLACE INTO telegram_messages (chat_id, message_id, question_id, role) VALUES (?, ?, ?, ?)").run(
		chatId,
		messageId,
		questionId,
		role,
	);
}

export function linkOf(db: DatabaseSync, chatId: number, messageId: number): MessageLink | undefined {
	const row = db.prepare("SELECT question_id, role FROM telegram_messages WHERE chat_id = ? AND message_id = ?").get(chatId, messageId);
	if (row === undefined) return undefined;
	return { questionId: number(row, "question_id"), role: text(row, "role") as MessageRole };
}

export function questionRow(db: DatabaseSync, id: number): QuestionRow | undefined {
	const row = db.prepare("SELECT task_id, question, choices, answered_at FROM questions WHERE id = ?").get(id);
	if (row === undefined) return undefined;
	const choices = row.choices;
	return {
		task: Number(text(row, "task_id")),
		question: text(row, "question"),
		choices: typeof choices === "string" ? (JSON.parse(choices) as string[]) : [],
		answered: row.answered_at !== null,
	};
}
