import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { movePairing } from "../../../src/channels/telegram/pairing-move.ts";
import { readPairing, writePairing } from "../../../src/store/pairing.ts";
import { fakeLog, testDatabase } from "./fakes.ts";

const PENDING = { salt: "0a1b", hash: "ffee", expiresAt: "2026-12-14T10:10:00.000Z", attempts: 2 };

describe("the one-time move of settings.json into the pairing table", () => {
	let t: ReturnType<typeof testDatabase>;
	let folder: string;
	let file: string;
	let log: ReturnType<typeof fakeLog>;

	beforeEach(() => {
		t = testDatabase();
		folder = join(t.folder, "config");
		file = join(folder, "settings.json");
		mkdirSync(folder, { recursive: true });
		log = fakeLog();
	});
	afterEach(() => t.remove());

	it("a paired chat survives the move: its value is in the table, and the file is gone", () => {
		writeFileSync(file, JSON.stringify({ telegram: { chatId: 4242 } }));
		movePairing(t.db, log, folder);
		expect(readPairing(t.db).chatId).toBe(4242);
		expect(existsSync(file)).toBe(false);
		expect(log.events).toEqual([{ level: "info", component: "pairing", code: "pairing.moved" }]);
	});

	it("an open code moves too, with its salted record", () => {
		writeFileSync(file, JSON.stringify({ telegram: { pending: PENDING } }));
		movePairing(t.db, log, folder);
		expect(readPairing(t.db).pending).toEqual(PENDING);
		expect(existsSync(file)).toBe(false);
	});

	it("with no settings file, nothing moves and nothing is logged", () => {
		movePairing(t.db, log, folder);
		expect(readPairing(t.db)).toEqual({});
		expect(log.events).toEqual([]);
	});

	it("a second start moves nothing and does not fail", () => {
		writeFileSync(file, JSON.stringify({ telegram: { chatId: 4242 } }));
		movePairing(t.db, log, folder);
		movePairing(t.db, log, folder);
		expect(readPairing(t.db).chatId).toBe(4242);
		expect(log.events.map((event) => event.code)).toEqual(["pairing.moved"]);
	});

	it("a broken settings file is logged by code and left in place", () => {
		writeFileSync(file, "{ not json");
		movePairing(t.db, log, folder);
		expect(readFileSync(file, "utf8")).toBe("{ not json");
		expect(readPairing(t.db)).toEqual({});
		expect(log.events).toEqual([{ level: "error", component: "pairing", code: "pairing.unreadable" }]);
	});

	it("a file that is not a pairing reads as none, and the file is still moved away", () => {
		writeFileSync(file, "[1, 2]");
		movePairing(t.db, log, folder);
		expect(readPairing(t.db)).toEqual({});
		expect(existsSync(file)).toBe(false);
	});

	it("a malformed open code is dropped, and the chat ID still moves", () => {
		writeFileSync(file, JSON.stringify({ telegram: { chatId: 4242, pending: { salt: 1 } } }));
		movePairing(t.db, log, folder);
		expect(readPairing(t.db)).toEqual({ chatId: 4242 });
	});

	it("a file that cannot be removed is logged by code, and its values stay in the table", () => {
		writeFileSync(file, JSON.stringify({ telegram: { chatId: 4242 } }));
		chmodSync(folder, 0o500);
		try {
			movePairing(t.db, log, folder);
		} finally {
			chmodSync(folder, 0o700);
		}
		expect(readPairing(t.db).chatId).toBe(4242);
		expect(log.events).toEqual([{ level: "error", component: "pairing", code: "pairing.move_failed" }]);
	});

	it("a table that already holds a pairing is kept, and the file is left in place", () => {
		writePairing(t.db, { chatId: 1 });
		writeFileSync(file, JSON.stringify({ telegram: { chatId: 4242 } }));
		movePairing(t.db, log, folder);
		expect(readPairing(t.db).chatId).toBe(1);
		expect(existsSync(file)).toBe(true);
		expect(log.events).toEqual([{ level: "warn", component: "pairing", code: "pairing.not_moved" }]);
	});
});
