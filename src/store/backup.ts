import { chmodSync, existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { privateFolder } from "./files.ts";
import { CONFIG } from "../config.ts";

export interface BackupPlan {
	database: string;
	tasks: string;
	backups: string;
	now: Date;
	/** How many backup runs to keep. */
	keep?: number;
}

export interface BackupResult {
	folder: string;
	files: string[];
	removed: string[];
}

/** A run's folder is named by its time, so the names sort in time order. */
const RUN_FOLDER = /^\d{4}-\d{2}-\d{2}T/;

/**
 * One run: the database, and the task file if it exists, copied with VACUUM INTO into a new folder named by the time.
 * VACUUM INTO works while the service writes. Then the oldest runs beyond `keep` (set in config.json) are removed. A run that
 * fails part way is removed too, so it doesn't count as a run.
 */
export function backup(plan: BackupPlan): BackupResult {
	const keep = plan.keep ?? CONFIG.backups.keepRuns;
	if (!Number.isInteger(keep) || keep < 1) throw new Error("Keep at least one backup run");
	if (!existsSync(plan.database)) throw new Error(`There is no database to back up at ${plan.database}`);
	const copies: Array<[source: string, name: string]> = [[plan.database, CONFIG.files.database]];
	if (existsSync(plan.tasks)) copies.push([plan.tasks, CONFIG.files.tasks]);
	const folder = join(plan.backups, plan.now.toISOString().replace(/[:.]/g, "-"));
	privateFolder(folder);
	try {
		for (const [source, name] of copies) copyDatabase(source, join(folder, name));
	} catch (error) {
		rmSync(folder, { recursive: true, force: true });
		throw error;
	}
	return { folder, files: copies.map(([, name]) => name), removed: pruneRuns(plan.backups, keep) };
}

function copyDatabase(source: string, target: string): void {
	const db = new DatabaseSync(source, { readOnly: true });
	try {
		db.prepare("VACUUM INTO ?").run(target);
	} finally {
		db.close();
	}
	// VACUUM INTO writes with the usual permissions, so the copy is restricted here.
	chmodSync(target, 0o600);
}

function pruneRuns(backups: string, keep: number): string[] {
	const runs = readdirSync(backups)
		.filter((name) => RUN_FOLDER.test(name))
		.sort();
	const removed = runs.slice(0, Math.max(0, runs.length - keep));
	for (const name of removed) rmSync(join(backups, name), { recursive: true, force: true });
	return removed;
}
