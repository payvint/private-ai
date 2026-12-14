/**
 * Pairing (architecture, section 10). `npm run pair` writes a one-time code, stored only as a salted hash, with an expiry and
 * an attempt cap. The running service pairs the chat that sends the code. After that only that chat is heard.
 * The settings file is private (mode 0600) in your config folder; it holds the chat ID and any open code, never the code.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { CONFIG } from "../../config.ts";
import { privateFile, privateFolder } from "../../store/files.ts";
import { isRecord } from "./guards.ts";
import { TelegramError } from "./api.ts";

/** 32 symbols without 0, O, 1 and I. 256 is a multiple of 32, so no random byte biases the code. */
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const MS_PER_MINUTE = 60 * 1000;

export interface PairingRecord {
	salt: string;
	hash: string;
	expiresAt: string;
	attempts: number;
}

export interface Settings {
	telegram?: { chatId?: number; pending?: PairingRecord };
}

export function readSettings(path: string): Settings {
	if (!existsSync(path)) return {};
	let value: unknown;
	try {
		value = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		throw new TelegramError("telegram.settings");
	}
	return isRecord(value) ? (value as Settings) : {};
}

function writeSettings(path: string, settings: Settings): void {
	privateFolder(dirname(path));
	const temp = `${path}.tmp`;
	writeFileSync(temp, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
	privateFile(temp);
	renameSync(temp, path);
}

/** A new code, grouped for reading, with its stored record. The code itself is never written down. */
export function newPairing(now: Date): { code: string; record: PairingRecord } {
	const { pairingCodeLength, pairingSaltBytes, pairingMinutes } = CONFIG.telegram;
	const raw = Array.from(randomBytes(pairingCodeLength), (byte) => ALPHABET.charAt(byte % ALPHABET.length)).join("");
	const salt = randomBytes(pairingSaltBytes).toString("hex");
	return {
		code: group(raw),
		record: {
			salt,
			hash: digest(salt, raw),
			expiresAt: new Date(now.getTime() + pairingMinutes * MS_PER_MINUTE).toISOString(),
			attempts: 0,
		},
	};
}

function group(raw: string): string {
	const size = CONFIG.telegram.pairingGroup;
	const parts: string[] = [];
	for (let i = 0; i < raw.length; i += size) parts.push(raw.slice(i, i + size));
	return parts.join("-");
}

function digest(salt: string, code: string): string {
	const plain = code.toUpperCase().replace(/[\s-]/g, "");
	return createHash("sha256").update(`${salt}:${plain}`).digest("hex");
}

/** True when the text is the open code. The comparison takes the same time whatever the text is. */
export function codeMatches(record: PairingRecord, text: string): boolean {
	const expected = Buffer.from(record.hash);
	const actual = Buffer.from(digest(record.salt, text));
	return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * Writes a new open code over any old one, and returns it for the terminal. A chat already paired is refused, unless
 * `replace` is set: then that chat stops being heard as the new code is written, and the new code's chat takes its place.
 */
export function startPairing(path: string, now: Date, replace = false): string {
	const settings = readSettings(path);
	if (pairedChat(settings) !== undefined && !replace) throw new TelegramError("telegram.already_paired");
	const { code, record } = newPairing(now);
	const kept = replace ? {} : settings.telegram;
	writeSettings(path, { ...settings, telegram: { ...kept, pending: record } });
	return code;
}

/** The open code, if the chat is not paired yet and the code is neither expired nor used up. */
export function livePairing(settings: Settings, now: Date): PairingRecord | undefined {
	const record = settings.telegram?.pending;
	if (record === undefined || settings.telegram?.chatId !== undefined) return undefined;
	if (Date.parse(record.expiresAt) <= now.getTime()) return undefined;
	if (record.attempts >= CONFIG.telegram.pairingAttempts) return undefined;
	return record;
}

/** Counts a wrong try at the open code. The code is cleared when the cap is reached. */
export function countAttempt(path: string, now: Date): void {
	const settings = readSettings(path);
	const record = livePairing(settings, now);
	if (record === undefined) return;
	const next = { ...record, attempts: record.attempts + 1 };
	const exhausted = next.attempts >= CONFIG.telegram.pairingAttempts;
	writeSettings(path, { ...settings, telegram: { ...settings.telegram, pending: exhausted ? undefined : next } });
}

export function pairedChat(settings: Settings): number | undefined {
	return settings.telegram?.chatId;
}

/** Pairs the chat and clears any open code. */
export function pairChat(path: string, chatId: number): void {
	writeSettings(path, { ...readSettings(path), telegram: { chatId } });
}
