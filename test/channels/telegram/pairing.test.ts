import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { errorCode } from "../../../src/channels/telegram/api.ts";
import {
	codeMatches,
	countAttempt,
	livePairing,
	newPairing,
	pairChat,
	pairedChat,
	readSettings,
	type Settings,
	startPairing,
} from "../../../src/channels/telegram/pairing.ts";
import { CONFIG } from "../../../src/config.ts";
import { modeOf, scratchFolder } from "../../helpers.ts";

const NOW = new Date("2026-12-14T10:00:00.000Z");
const CODE_SHAPE = /^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){2}$/;

describe("pairing", () => {
	let scratch: { path: string; remove: () => void };
	let path: string;
	beforeEach(() => {
		scratch = scratchFolder("tg-pair-");
		path = join(scratch.path, "config", "settings.json");
	});
	afterEach(() => scratch.remove());

	it("makes a grouped code of the configured length, from a symbol set with no look-alikes", () => {
		const { code } = newPairing(NOW);
		expect(code).toMatch(CODE_SHAPE);
		expect(code.replace(/-/g, "")).toHaveLength(CONFIG.telegram.pairingCodeLength);
	});

	it("two new codes differ", () => {
		expect(newPairing(NOW).code).not.toBe(newPairing(NOW).code);
	});

	it("matches the code whatever case or spacing it is typed in, and refuses any other", () => {
		const { code, record } = newPairing(NOW);
		expect(codeMatches(record, code)).toBe(true);
		expect(codeMatches(record, code.toLowerCase().replace(/-/g, " "))).toBe(true);
		expect(codeMatches(record, "WRONG-CODE-HERE")).toBe(false);
	});

	it("stores a salted hash, never the code, and gives it an expiry", () => {
		const { code, record } = newPairing(NOW);
		expect(JSON.stringify(record)).not.toContain(code.replace(/-/g, ""));
		expect(Date.parse(record.expiresAt)).toBe(NOW.getTime() + CONFIG.telegram.pairingMinutes * 60 * 1000);
		expect(record.attempts).toBe(0);
	});

	it("startPairing writes the record into a private settings file and returns the code", () => {
		const code = startPairing(path, NOW);
		expect(code).toMatch(CODE_SHAPE);
		expect(modeOf(path)).toBe(0o600);
		expect(readFileSync(path, "utf8")).not.toContain(code.replace(/-/g, ""));
		expect(livePairing(readSettings(path), NOW)).toBeDefined();
	});

	it("reads missing settings as none, and refuses a settings file that is not JSON by code", () => {
		expect(readSettings(path)).toEqual({});
		startPairing(path, NOW);
		writeFileSync(path, "{ not json");
		try {
			readSettings(path);
			throw new Error("expected a refusal");
		} catch (error) {
			expect(errorCode(error)).toBe("telegram.settings");
		}
	});

	it("reads a settings file that holds something other than an object as none", () => {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, "[1, 2]");
		expect(readSettings(path)).toEqual({});
	});

	it("an expired, used-up or already-paired code is not live", () => {
		const { record } = newPairing(NOW);
		const live: Settings = { telegram: { pending: record } };
		expect(livePairing(live, NOW)).toBeDefined();
		const later = new Date(NOW.getTime() + CONFIG.telegram.pairingMinutes * 60 * 1000);
		expect(livePairing(live, later)).toBeUndefined();
		expect(livePairing({ telegram: { pending: { ...record, attempts: CONFIG.telegram.pairingAttempts } } }, NOW)).toBeUndefined();
		expect(livePairing({ telegram: { chatId: 1, pending: record } }, NOW)).toBeUndefined();
		expect(livePairing({}, NOW)).toBeUndefined();
	});

	it("each wrong try counts, and the code is cleared at the cap", () => {
		startPairing(path, NOW);
		for (let i = 1; i < CONFIG.telegram.pairingAttempts; i++) {
			countAttempt(path, NOW);
			expect(readSettings(path).telegram?.pending?.attempts).toBe(i);
		}
		countAttempt(path, NOW);
		expect(readSettings(path).telegram?.pending).toBeUndefined();
	});

	it("counting with no live code changes nothing", () => {
		countAttempt(path, NOW);
		expect(readSettings(path)).toEqual({});
	});

	it("a chat already paired is not paired again by a new code, unless replace is set", () => {
		startPairing(path, NOW);
		pairChat(path, 4242);
		try {
			startPairing(path, NOW);
			throw new Error("expected a refusal");
		} catch (error) {
			expect(errorCode(error)).toBe("telegram.already_paired");
		}
		expect(pairedChat(readSettings(path))).toBe(4242);
	});

	it("with replace, the paired chat is dropped and a new code is open", () => {
		pairChat(path, 4242);
		const code = startPairing(path, NOW, true);
		expect(code).toMatch(CODE_SHAPE);
		expect(pairedChat(readSettings(path))).toBeUndefined();
		expect(livePairing(readSettings(path), NOW)).toBeDefined();
	});

	it("pairing the chat stores its ID and clears the open code", () => {
		startPairing(path, NOW);
		pairChat(path, 4242);
		expect(pairedChat(readSettings(path))).toBe(4242);
		expect(readSettings(path).telegram?.pending).toBeUndefined();
		expect(modeOf(path)).toBe(0o600);
		expect(statSync(path).size).toBeGreaterThan(0);
	});
});
