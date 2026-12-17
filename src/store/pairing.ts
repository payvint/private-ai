/**
 * The pairing (ticket 46): the paired chat and any open code, in the `pairing` table. The table has one row. The open code
 * is kept only as a salted hash, never in clear.
 */
import type { DatabaseSync } from "node:sqlite";
import { number, type Row, text } from "./rows.ts";

export interface PairingRecord {
	salt: string;
	hash: string;
	expiresAt: string;
	attempts: number;
}

export interface Pairing {
	chatId?: number;
	pending?: PairingRecord;
}

/** The pairing as stored. An empty table reads as no pairing. */
export function readPairing(db: DatabaseSync): Pairing {
	const row = db.prepare("SELECT chat_id, salt, hash, expires_at, attempts FROM pairing WHERE id = 1").get() as Row | undefined;
	if (row === undefined) return {};
	const chatId = row.chat_id === null ? undefined : number(row, "chat_id");
	const pending =
		row.salt === null
			? undefined
			: {
					salt: text(row, "salt"),
					hash: text(row, "hash"),
					expiresAt: text(row, "expires_at"),
					attempts: number(row, "attempts"),
				};
	return { chatId, pending };
}

/** Replaces the stored pairing with this one. */
export function writePairing(db: DatabaseSync, pairing: Pairing): void {
	db.prepare(
		`INSERT INTO pairing (id, chat_id, salt, hash, expires_at, attempts) VALUES (1, ?, ?, ?, ?, ?)
		 ON CONFLICT (id) DO UPDATE SET chat_id = excluded.chat_id, salt = excluded.salt, hash = excluded.hash,
		 expires_at = excluded.expires_at, attempts = excluded.attempts`,
	).run(
		pairing.chatId ?? null,
		pairing.pending?.salt ?? null,
		pairing.pending?.hash ?? null,
		pairing.pending?.expiresAt ?? null,
		pairing.pending?.attempts ?? 0,
	);
}
