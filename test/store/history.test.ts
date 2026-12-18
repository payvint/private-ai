import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { historyLines, recentHistory, recordHistory } from "../../src/store/history.ts";
import { testDatabase } from "../channels/telegram/fakes.ts";

const T0 = Date.parse("2026-12-15T08:00:00.000Z");
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();
const NOW = new Date(T0 + 60 * 60_000);

describe("the chat history", () => {
	let scratch: ReturnType<typeof testDatabase>;

	beforeEach(() => {
		scratch = testDatabase();
	});
	afterEach(() => scratch.remove());

	it("keeps your message and the bot's reply in the order they were sent, oldest first", () => {
		recordHistory(scratch.db, { chatId: 1, messageId: 20, fromYou: true, text: "70.2 kg", at: at(0) });
		recordHistory(scratch.db, { chatId: 1, messageId: 21, fromYou: false, text: "Got it: 70.2 kg today", at: at(0) });
		recordHistory(scratch.db, { chatId: 1, messageId: 22, fromYou: true, text: "no 72", at: at(1) });
		const entries = recentHistory(scratch.db, 1, { now: NOW });
		expect(entries.map((entry) => [entry.fromYou, entry.text])).toEqual([
			[true, "70.2 kg"],
			[false, "Got it: 70.2 kg today"],
			[true, "no 72"],
		]);
	});

	it("a duplicate write keeps one row", () => {
		recordHistory(scratch.db, { chatId: 1, messageId: 20, fromYou: true, text: "70.2 kg", at: at(0) });
		recordHistory(scratch.db, { chatId: 1, messageId: 20, fromYou: true, text: "70.2 kg", at: at(0) });
		expect(recentHistory(scratch.db, 1, { now: NOW })).toHaveLength(1);
	});

	it("reads only the chat asked for", () => {
		recordHistory(scratch.db, { chatId: 1, messageId: 20, fromYou: true, text: "mine", at: at(0) });
		recordHistory(scratch.db, { chatId: 2, messageId: 20, fromYou: true, text: "theirs", at: at(0) });
		expect(recentHistory(scratch.db, 2, { now: NOW }).map((entry) => entry.text)).toEqual(["theirs"]);
	});

	it("stops at the limit, keeping the newest entries", () => {
		for (let id = 1; id <= 5; id++) recordHistory(scratch.db, { chatId: 1, messageId: id, fromYou: true, text: `m${id}`, at: at(id) });
		expect(recentHistory(scratch.db, 1, { now: NOW, limit: 2 }).map((entry) => entry.text)).toEqual(["m4", "m5"]);
	});

	it("leaves out messages sent before the window", () => {
		recordHistory(scratch.db, { chatId: 1, messageId: 1, fromYou: true, text: "old", at: at(0) });
		recordHistory(scratch.db, { chatId: 1, messageId: 2, fromYou: true, text: "recent", at: at(50) });
		expect(recentHistory(scratch.db, 1, { now: NOW, sinceHours: 0.5 }).map((entry) => entry.text)).toEqual(["recent"]);
	});

	it("reads only the messages with a smaller ID than before", () => {
		recordHistory(scratch.db, { chatId: 1, messageId: 1, fromYou: true, text: "first", at: at(0) });
		recordHistory(scratch.db, { chatId: 1, messageId: 2, fromYou: true, text: "second", at: at(1) });
		recordHistory(scratch.db, { chatId: 1, messageId: 3, fromYou: true, text: "current", at: at(2) });
		expect(recentHistory(scratch.db, 1, { now: NOW, before: 3 }).map((entry) => entry.text)).toEqual(["first", "second"]);
	});

	it("prunes the entries older than the kept days when a new one is written", () => {
		recordHistory(scratch.db, { chatId: 1, messageId: 1, fromYou: true, text: "old", at: "2026-10-01T08:00:00.000Z" });
		recordHistory(scratch.db, { chatId: 1, messageId: 2, fromYou: true, text: "new", at: at(0) });
		expect(recentHistory(scratch.db, 1, { now: NOW, sinceHours: 24 * 400 }).map((entry) => entry.text)).toEqual(["new"]);
	});

	it("says who wrote each line and how long ago, in words", () => {
		const entries = [
			{ chatId: 1, messageId: 1, fromYou: true, text: "no 72", at: at(57) },
			{ chatId: 1, messageId: 2, fromYou: false, text: "Got it: 70.2 kg today", at: at(57) },
			{ chatId: 1, messageId: 3, fromYou: true, text: "just sent", at: at(59.5) },
			{ chatId: 1, messageId: 4, fromYou: false, text: "an hour old", at: at(-90) },
		];
		expect(historyLines(entries, NOW)).toEqual([
			"the person, 3 min ago: no 72",
			"the assistant, 3 min ago: Got it: 70.2 kg today",
			"the person, just now: just sent",
			"the assistant, 2 h ago: an hour old",
		]);
	});
});
