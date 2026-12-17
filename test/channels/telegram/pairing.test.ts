import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { errorCode } from "../../../src/channels/telegram/api.ts";
import { codeMatches, countAttempt, livePairing, newPairing, pairChat, pairedChat, startPairing } from "../../../src/channels/telegram/pairing.ts";
import { CONFIG } from "../../../src/config.ts";
import { type Pairing, readPairing } from "../../../src/store/pairing.ts";
import { testDatabase } from "./fakes.ts";

const NOW = new Date("2026-12-14T10:00:00.000Z");
const CODE_SHAPE = /^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){2}$/;

describe("pairing", () => {
	let t: ReturnType<typeof testDatabase>;
	beforeEach(() => {
		t = testDatabase();
	});
	afterEach(() => t.remove());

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

	it("an empty pairing table reads as no pairing", () => {
		expect(readPairing(t.db)).toEqual({});
	});

	it("startPairing keeps the salted record in the table and returns the code", () => {
		const code = startPairing(t.db, NOW);
		expect(code).toMatch(CODE_SHAPE);
		const stored = readPairing(t.db);
		expect(livePairing(stored, NOW)).toBeDefined();
		expect(JSON.stringify(stored)).not.toContain(code.replace(/-/g, ""));
	});

	it("an expired, used-up or already-paired code is not live", () => {
		const { record } = newPairing(NOW);
		const live: Pairing = { pending: record };
		expect(livePairing(live, NOW)).toBeDefined();
		const later = new Date(NOW.getTime() + CONFIG.telegram.pairingMinutes * 60 * 1000);
		expect(livePairing(live, later)).toBeUndefined();
		expect(livePairing({ pending: { ...record, attempts: CONFIG.telegram.pairingAttempts } }, NOW)).toBeUndefined();
		expect(livePairing({ chatId: 1, pending: record }, NOW)).toBeUndefined();
		expect(livePairing({}, NOW)).toBeUndefined();
	});

	it("each wrong try counts, and the code is cleared at the cap", () => {
		startPairing(t.db, NOW);
		for (let i = 1; i < CONFIG.telegram.pairingAttempts; i++) {
			countAttempt(t.db, NOW);
			expect(readPairing(t.db).pending?.attempts).toBe(i);
		}
		countAttempt(t.db, NOW);
		expect(readPairing(t.db).pending).toBeUndefined();
	});

	it("counting with no live code changes nothing", () => {
		countAttempt(t.db, NOW);
		expect(readPairing(t.db)).toEqual({});
	});

	it("a chat already paired is not paired again by a new code, unless replace is set", () => {
		startPairing(t.db, NOW);
		pairChat(t.db, 4242);
		try {
			startPairing(t.db, NOW);
			throw new Error("expected a refusal");
		} catch (error) {
			expect(errorCode(error)).toBe("telegram.already_paired");
		}
		expect(pairedChat(readPairing(t.db))).toBe(4242);
	});

	it("with replace, the paired chat is dropped and a new code is open", () => {
		pairChat(t.db, 4242);
		const code = startPairing(t.db, NOW, true);
		expect(code).toMatch(CODE_SHAPE);
		expect(pairedChat(readPairing(t.db))).toBeUndefined();
		expect(livePairing(readPairing(t.db), NOW)).toBeDefined();
	});

	it("pairing the chat stores its ID and clears the open code", () => {
		startPairing(t.db, NOW);
		pairChat(t.db, 4242);
		expect(pairedChat(readPairing(t.db))).toBe(4242);
		expect(readPairing(t.db).pending).toBeUndefined();
	});

	it("pairing works with no settings file: a code, then the chat, all in the table", () => {
		const code = startPairing(t.db, NOW);
		expect(codeMatches(readPairing(t.db).pending as NonNullable<Pairing["pending"]>, code)).toBe(true);
		pairChat(t.db, 7);
		expect(pairedChat(readPairing(t.db))).toBe(7);
	});
});
