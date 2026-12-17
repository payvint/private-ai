import type { DatabaseSync } from "node:sqlite";
import type { PartText } from "../models/types.ts";
import { type Row, text } from "./rows.ts";

/**
 * The texts of context parts, by version (architecture, section 14; ADR 6). A text is saved once: the same text always has the
 * same version, so saving it again changes nothing. The table is private, so private parts may be kept here.
 */
export function saveTexts(db: DatabaseSync, parts: readonly PartText[], at: string): void {
	const insert = db.prepare("INSERT OR IGNORE INTO context_texts (hash, name, label, text, first_at) VALUES (?, ?, ?, ?, ?)");
	for (const part of parts) insert.run(part.version, part.name, part.label, part.text, at);
}

/** The stored text of a version, or undefined if no text was saved under it. */
export function textOf(db: DatabaseSync, version: string): string | undefined {
	const row: Row | undefined = db.prepare("SELECT text FROM context_texts WHERE hash = ?").get(version);
	return row === undefined ? undefined : text(row, "text");
}
