/**
 * The service's Claude spend this month, read from the call log (architecture, section 8). The month is UTC, so the
 * cap resets at the same moment on every Mac.
 */
import type { DatabaseSync } from "node:sqlite";
import { number } from "../store/rows.ts";

/** The first instant of the month of `now`, as the call log stores times. */
export function monthStart(now: Date): string {
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

/** The estimated cost of every Claude call that started at or after `since`, in dollars. */
export function spentSince(db: DatabaseSync, since: string): number {
	const row = db
		.prepare("SELECT COALESCE(SUM(cost), 0) AS total FROM calls WHERE side = 'claude' AND started_at >= ?")
		.get(since);
	return number(row, "total");
}
