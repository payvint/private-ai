import type { SQLOutputValue } from "node:sqlite";

/** A row as node:sqlite returns it: untyped, with no prototype. The readers below check each value. */
export type Row = Record<string, SQLOutputValue>;

function field(row: Row | undefined, column: string): SQLOutputValue {
	const value = row?.[column];
	if (value === undefined) throw new Error(`The row has no ${column} column`);
	return value;
}

export function text(row: Row | undefined, column: string): string {
	const value = field(row, column);
	if (typeof value !== "string") throw new Error(`${column} is not text`);
	return value;
}

export function number(row: Row | undefined, column: string): number {
	const value = field(row, column);
	if (typeof value === "number") return value;
	if (typeof value === "bigint") return Number(value);
	throw new Error(`${column} is not a number`);
}
