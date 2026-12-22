import type { DatabaseSync } from "node:sqlite";
import { number, type Row, text } from "./rows.ts";
import { indexText } from "./search.ts";
import { transaction } from "./transaction.ts";
import { type Label, LABELS, type MemoryKind, MEMORY_KINDS, oneOf } from "./types.ts";

export interface MemoryVersion {
	version: number;
	body: string;
	label: Label;
	createdAt: string;
}

export interface MemoryItem extends MemoryVersion {
	id: string;
	kind: MemoryKind;
	uses: number;
	helped: number;
}

/**
 * Adds a version of an item, creating the item on first use, in one transaction. Earlier versions are kept, so a replay can rebuild
 * any past context. Returns the new version number.
 */
export function putMemory(db: DatabaseSync, entry: MemoryEntry): number {
	return transaction(db, () => insertMemoryVersion(db, entry));
}

/** What a version holds: the item, its body, its label and when it was written. */
export interface MemoryEntry {
	id: string;
	kind: MemoryKind;
	body: string;
	label: Label;
	at: string;
}

/**
 * Adds a version without a transaction of its own: a caller that is in one (an effect) uses this. Only a lesson is indexed for
 * search, and only its current version. Returns the new version number.
 */
export function insertMemoryVersion(db: DatabaseSync, entry: MemoryEntry): number {
	db.prepare("INSERT INTO memory_items (id, kind) VALUES (?, ?) ON CONFLICT (id) DO NOTHING").run(entry.id, entry.kind);
	const kind = oneOf(text(db.prepare("SELECT kind FROM memory_items WHERE id = ?").get(entry.id), "kind"), MEMORY_KINDS, "kind");
	if (kind !== entry.kind) throw new Error("This item exists as a different kind");
	const latest = number(
		db.prepare("SELECT COALESCE(MAX(version), 0) AS latest FROM memory_versions WHERE item_id = ?").get(entry.id),
		"latest",
	);
	const version = latest + 1;
	db.prepare("INSERT INTO memory_versions (item_id, version, body, label, created_at) VALUES (?, ?, ?, ?, ?)").run(
		entry.id,
		version,
		entry.body,
		entry.label,
		entry.at,
	);
	if (entry.kind === "lesson") indexText(db, { kind: "lesson", ref: entry.id, label: entry.label, body: entry.body });
	return version;
}

/** An item's current version and counters, or undefined if there is no such item. */
export function getMemory(db: DatabaseSync, id: string): MemoryItem | undefined {
	const row: Row | undefined = db
		.prepare(
			`SELECT i.id, i.kind, i.uses, i.helped, v.version, v.body, v.label, v.created_at
       FROM memory_items i JOIN memory_versions v ON v.item_id = i.id
       WHERE i.id = ? ORDER BY v.version DESC LIMIT 1`,
		)
		.get(id);
	if (row === undefined) return undefined;
	return {
		id: text(row, "id"),
		kind: oneOf(text(row, "kind"), MEMORY_KINDS, "kind"),
		uses: number(row, "uses"),
		helped: number(row, "helped"),
		...versionOf(row),
	};
}

/** Every version of an item, oldest first. */
export function memoryVersions(db: DatabaseSync, id: string): MemoryVersion[] {
	const rows = db
		.prepare("SELECT version, body, label, created_at FROM memory_versions WHERE item_id = ? ORDER BY version")
		.all(id);
	return rows.map(versionOf);
}

/** Counts a use of a lesson, and whether it helped. */
export function countUse(db: DatabaseSync, id: string, helped: boolean): void {
	const result = db
		.prepare("UPDATE memory_items SET uses = uses + 1, helped = helped + ? WHERE id = ?")
		.run(helped ? 1 : 0, id);
	if (Number(result.changes) === 0) throw new Error("There is no such item to count");
}

/** Saves the summary of a past task, and indexes it for search. A task has one summary. */
export function saveTaskSummary(db: DatabaseSync, entry: { task: string; body: string; label: Label; at: string }): void {
	transaction(db, () => {
		db.prepare("INSERT INTO task_summaries (task_id, body, label, created_at) VALUES (?, ?, ?, ?)").run(
			entry.task,
			entry.body,
			entry.label,
			entry.at,
		);
		indexText(db, { kind: "task", ref: entry.task, label: entry.label, body: entry.body });
	});
}

function versionOf(row: Row): MemoryVersion {
	return {
		version: number(row, "version"),
		body: text(row, "body"),
		label: oneOf(text(row, "label"), LABELS, "label"),
		createdAt: text(row, "created_at"),
	};
}

/** Whether a task has already left its summary. A close that runs again after a crash checks this first. */
export function hasTaskSummary(db: DatabaseSync, task: string): boolean {
	return db.prepare("SELECT 1 FROM task_summaries WHERE task_id = ?").get(task) !== undefined;
}
