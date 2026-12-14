/** Who may see an item. Claude only ever gets public ones. */
export const LABELS = ["private", "public"] as const;
export type Label = (typeof LABELS)[number];

/** A profile fact has a date; a lesson is searched and gets counters. */
export const MEMORY_KINDS = ["fact", "lesson"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

/** What the full-text index holds: lessons, and summaries of past tasks. */
export const INDEX_KINDS = ["lesson", "task"] as const;
export type IndexKind = (typeof INDEX_KINDS)[number];

/** Checks a value read from the database. The message names the column, never the value. */
export function oneOf<T extends string>(value: string, options: readonly T[], column: string): T {
	const found = options.find((option) => option === value);
	if (found === undefined) throw new Error(`${column} holds a value this code doesn't know`);
	return found;
}
