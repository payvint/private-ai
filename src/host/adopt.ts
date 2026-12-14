/**
 * Adopting a release (architecture, section 3). The first time a release runs, your data folder has not seen it, and the
 * release may migrate your database or task file. So the host backs both up first, then records the release. A backup
 * that fails stops the start, so the release never runs on data that has no backup.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { AppLog } from "../log/app-log.ts";
import { backup } from "../store/backup.ts";
import { privateFile } from "../store/files.ts";

export interface AdoptOptions {
	database: string;
	tasks: string;
	backups: string;
	/** The adoption record in your data folder: `{ release }`. */
	adopted: string;
	release: string;
	now: Date;
	log: AppLog;
}

export interface Adoption {
	adopted: boolean;
	/** The backup run made first, when there was a database to back up. */
	backup?: string;
}

/** The release the data folder last adopted, or undefined when there is no record, or the record does not read. */
export function adoptedRelease(path: string): string | undefined {
	if (!existsSync(path)) return undefined;
	try {
		const value = (JSON.parse(readFileSync(path, "utf8")) as { release?: unknown }).release;
		return typeof value === "string" ? value : undefined;
	} catch {
		return undefined;
	}
}

export function adoptRelease(options: AdoptOptions): Adoption {
	if (adoptedRelease(options.adopted) === options.release) return { adopted: false };
	const made = existsSync(options.database)
		? backup({ database: options.database, tasks: options.tasks, backups: options.backups, now: options.now })
		: undefined;
	writeFileSync(options.adopted, `${JSON.stringify({ release: options.release, adoptedAt: options.now.toISOString() }, null, 2)}\n`);
	privateFile(options.adopted);
	options.log.write({ level: "info", component: "deploy", code: "adopted" });
	return made === undefined ? { adopted: true } : { adopted: true, backup: made.folder };
}
