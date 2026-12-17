import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { privateFile, privateFolder } from "./files.ts";
import { MIGRATIONS, migrate, userVersion } from "./migrations.ts";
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

/**
 * Opens the database the running service owns, from a script in your terminal, such as `npm run pair`. It changes no folder
 * and no schema, and refuses a database at another schema version than this code's: a script from a newer checkout must not
 * upgrade the live database outside a deploy, which backs it up first.
 */
export function openServiceDatabase(path: string, migrations: readonly string[] = MIGRATIONS): DatabaseSync {
	if (!existsSync(path)) throw new Error("store.missing");
	const db = new DatabaseSync(path);
	try {
		db.exec(`PRAGMA busy_timeout = ${CONFIG.database.busyTimeoutMs}; PRAGMA foreign_keys = ON;`);
		if (userVersion(db) !== migrations.length) throw new Error("store.version_mismatch");
	} catch (error) {
		db.close();
		throw error;
	}
	return db;
}
