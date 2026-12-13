import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { number } from "../src/store/rows.ts";

/** A folder of this test's own, under the system's temp folder. `remove` deletes it. */
export function scratchFolder(prefix: string): { path: string; remove: () => void } {
	const path = mkdtempSync(join(tmpdir(), prefix));
	return { path, remove: () => rmSync(path, { recursive: true, force: true }) };
}

/** The number of rows in a table. */
export function count(db: DatabaseSync, table: string): number {
	return number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(), "n");
}

/** The permission bits of a file or folder, such as 0o600. */
export function modeOf(path: string): number {
	return statSync(path).mode & 0o777;
}
