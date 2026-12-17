/**
 * Reads the public copy of the app log from the outbox (logs/<day>.jsonl, see app-log.ts). It only reads: a missing folder
 * or a bad line is skipped, never an error. `npm run logs` uses it.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type PublicEntry = Record<string, unknown>;

const DAY_LOG = /^\d{4}-\d{2}-\d{2}\.jsonl$/;

/** The day files in the folder, newest first. */
function dayFiles(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((name) => DAY_LOG.test(name))
		.sort()
		.reverse();
}

/** The lines of one file that parse as JSON objects, in file order. */
function entriesOf(path: string): PublicEntry[] {
	const entries: PublicEntry[] = [];
	for (const line of readFileSync(path, "utf8").split("\n")) {
		try {
			const value = JSON.parse(line) as unknown;
			if (typeof value === "object" && value !== null && !Array.isArray(value)) entries.push(value as PublicEntry);
		} catch {
			// A half-written line is skipped.
		}
	}
	return entries;
}

/** The last `count` entries, oldest first, taken from the newest day files. */
export function recentEntries(dir: string, count: number): PublicEntry[] {
	const collected: PublicEntry[] = [];
	for (const name of dayFiles(dir)) {
		if (collected.length >= count) break;
		collected.unshift(...entriesOf(join(dir, name)));
	}
	return collected.slice(Math.max(0, collected.length - count));
}

const shown = (value: unknown): string => (typeof value === "string" && value !== "" ? value : "-");

/** One line: time, level, component, code and task. */
export function formatEntry(entry: PublicEntry): string {
	return [shown(entry.time), shown(entry.level), shown(entry.component), shown(entry.code), shown(entry.task)].join(" ");
}
