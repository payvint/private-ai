import type { DatabaseSync } from "node:sqlite";
import { number, type Row, text } from "./rows.ts";
import { type IndexKind, INDEX_KINDS, type Label, LABELS, oneOf } from "./types.ts";
import { CONFIG } from "../config.ts";

/** Replaces what the index holds for one item, so only its current text is searched. */
export function indexText(db: DatabaseSync, entry: { kind: IndexKind; ref: string; label: Label; body: string }): void {
	db.prepare("DELETE FROM search_index WHERE kind = ? AND ref = ?").run(entry.kind, entry.ref);
	db.prepare("INSERT INTO search_index (body, kind, ref, label) VALUES (?, ?, ?, ?)").run(
		entry.body,
		entry.kind,
		entry.ref,
		entry.label,
	);
}

export interface Hit {
	kind: IndexKind;
	ref: string;
	label: Label;
	/** BM25: lower is a better match. */
	score: number;
}

/**
 * Ranks items by BM25. Only items with one of `labels` take part, and the label filter runs before the limit, so a
 * search limited to public items never returns a private one. Each word is quoted, so punctuation in a query can't
 * break the syntax.
 */
export function search(db: DatabaseSync, query: string, options: { labels: readonly Label[]; limit?: number }): Hit[] {
	const limit = options.limit ?? CONFIG.search.defaultLimit;
	if (!Number.isInteger(limit) || limit < 1) throw new Error("The limit must be a whole number of 1 or more");
	const match = toMatch(query);
	if (match === undefined || options.labels.length === 0) return [];
	const marks = options.labels.map(() => "?").join(", ");
	const rows = db
		.prepare(
			`SELECT kind, ref, label, bm25(search_index) AS score FROM search_index
       WHERE search_index MATCH ? AND label IN (${marks}) ORDER BY score LIMIT ?`,
		)
		.all(match, ...options.labels, limit);
	return rows.map(toHit);
}

function toMatch(query: string): string | undefined {
	const words = query.split(/\s+/).filter((word) => word.length > 0);
	if (words.length === 0) return undefined;
	return words.map((word) => `"${word.replaceAll('"', '""')}"`).join(" ");
}

function toHit(row: Row): Hit {
	return {
		kind: oneOf(text(row, "kind"), INDEX_KINDS, "kind"),
		ref: text(row, "ref"),
		label: oneOf(text(row, "label"), LABELS, "label"),
		score: number(row, "score"),
	};
}
