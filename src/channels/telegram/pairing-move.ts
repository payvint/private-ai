/**
 * The one-time move (ticket 46): an old settings.json in the config folder is read into the `pairing` table, then removed.
 * A file that can't be read, or a table that already holds a pairing, is logged by code and left in place.
 */
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { paths } from "../../config.ts";
import type { AppLog } from "../../log/app-log.ts";
import { type Pairing, readPairing, writePairing } from "../../store/pairing.ts";
import { isRecord } from "./guards.ts";

/** Moves the old settings file's pairing into the table, then removes the file. Nothing happens when there is no file. */
export function movePairing(db: DatabaseSync, log: AppLog, folder: string = paths().config): void {
	const path = join(folder, "settings.json");
	if (!existsSync(path)) return;
	let legacy: Pairing;
	try {
		legacy = parseLegacy(readFileSync(path, "utf8"));
	} catch {
		log.write({ level: "error", component: "pairing", code: "pairing.unreadable" });
		return;
	}
	const stored = readPairing(db);
	if (stored.chatId !== undefined || stored.pending !== undefined) {
		log.write({ level: "warn", component: "pairing", code: "pairing.not_moved" });
		return;
	}
	try {
		writePairing(db, legacy);
		unlinkSync(path);
	} catch {
		log.write({ level: "error", component: "pairing", code: "pairing.move_failed" });
		return;
	}
	log.write({ level: "info", component: "pairing", code: "pairing.moved" });
}

/** The pairing in the old file's text. Anything that isn't a pairing reads as none. */
function parseLegacy(text: string): Pairing {
	const value: unknown = JSON.parse(text);
	if (!isRecord(value) || !isRecord(value.telegram)) return {};
	const telegram = value.telegram;
	const pending = telegram.pending;
	const chatId = typeof telegram.chatId === "number" ? telegram.chatId : undefined;
	if (!isRecord(pending)) return { chatId };
	const { salt, hash, expiresAt, attempts } = pending;
	if (typeof salt !== "string" || typeof hash !== "string" || typeof expiresAt !== "string" || typeof attempts !== "number") {
		return { chatId };
	}
	return { chatId, pending: { salt, hash, expiresAt, attempts } };
}
