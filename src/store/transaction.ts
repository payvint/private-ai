import type { DatabaseSync } from "node:sqlite";

/**
 * Runs `work` in one transaction: all its changes are saved, or none are. Transactions don't nest, so `work` must not
 * call this again.
 */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
	db.exec("BEGIN IMMEDIATE");
	try {
		const result = work();
		db.exec("COMMIT");
		return result;
	} catch (error) {
		db.exec("ROLLBACK");
		throw error;
	}
}
