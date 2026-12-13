import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { privateFile, privateFolder } from "./files.ts";
import { MIGRATIONS, migrate } from "./migrations.ts";
import { CONFIG } from "../config.ts";

/**
 * Opens the database at `path`, created with mode 0600 in a 0700 folder, in WAL mode, and upgrades its schema. A reader
 * can read while the service writes.
 */
export function openDatabase(path: string, migrations: readonly string[] = MIGRATIONS): DatabaseSync {
	privateFolder(dirname(path));
	privateFile(path);
	const db = new DatabaseSync(path);
	try {
		db.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = ${CONFIG.database.busyTimeoutMs}; PRAGMA foreign_keys = ON;`);
		migrate(db, migrations);
	} catch (error) {
		db.close();
		throw error;
	}
	return db;
}
