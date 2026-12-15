import { describe, expect, it } from "vitest";
import { type Body, decide } from "../../../src/channels/telegram/ingest.ts";
import { newPairing, type Settings } from "../../../src/channels/telegram/pairing.ts";
import { callbackUpdate, textUpdate } from "./fakes.ts";

const NOW = new Date("2026-12-14T10:00:00.000Z");
const PAIRED: Settings = { telegram: { chatId: 1 } };

function parsed(body: string): Body {
	return JSON.parse(body) as Body;
}

describe("deciding what to save", () => {
	it("a paired chat's message is saved to be handled", () => {
		const update = textUpdate(10, 1, "hello");
		expect(decide(update, PAIRED, NOW)).toEqual({
			row: { updateId: 10, body: JSON.stringify({ kind: "update", update }), handled: false },
			attempt: false,
		});
	});

	it("a paired chat's button press is saved to be handled", () => {
		const update = callbackUpdate(11, 1, "a:1:0");
		const decision = decide(update, PAIRED, NOW);
		expect(decision.row.handled).toBe(false);
		expect(parsed(decision.row.body)).toEqual({ kind: "update", update });
	});

	it("another chat is ignored: no body is kept, and its ID still counts", () => {
		expect(decide(textUpdate(12, 999, "secret"), PAIRED, NOW)).toEqual({
			row: { updateId: 12, body: "", handled: true },
			attempt: false,
		});
	});

	it("an update with no message or button press is ignored", () => {
		expect(decide({ update_id: 13 }, PAIRED, NOW).row).toEqual({ updateId: 13, body: "", handled: true });
		expect(decide({ update_id: 14 }, {}, NOW).row).toEqual({ updateId: 14, body: "", handled: true });
	});

	it("with no chat paired and no code open, a stranger is ignored and is not counted", () => {
		expect(decide(textUpdate(15, 77, "hi"), {}, NOW)).toEqual({
			row: { updateId: 15, body: "", handled: true },
			attempt: false,
		});
	});

	it("the open code, sent by a chat not yet paired, is saved as a pairing row", () => {
		const { code, record } = newPairing(NOW);
		const decision = decide(textUpdate(16, 77, code), { telegram: { pending: record } }, NOW);
		expect(decision.row.handled).toBe(false);
		expect(decision.attempt).toBe(false);
		expect(parsed(decision.row.body)).toEqual({ kind: "pair", chatId: 77, messageId: 16 });
	});

	it("a wrong text from a chat not yet paired is ignored and counts as a try", () => {
		const { record } = newPairing(NOW);
		expect(decide(textUpdate(17, 77, "wrong"), { telegram: { pending: record } }, NOW)).toEqual({
			row: { updateId: 17, body: "", handled: true },
			attempt: true,
		});
	});

	it("a button press from a chat not yet paired counts as a try, and its code is not matched", () => {
		const { record } = newPairing(NOW);
		const decision = decide(callbackUpdate(18, 77, "a:1:0"), { telegram: { pending: record } }, NOW);
		expect(decision.attempt).toBe(true);
		expect(decision.row.body).toBe("");
	});

	it("an expired code is not matched, and nothing counts", () => {
		const { code, record } = newPairing(NOW);
		const later = new Date(Date.parse(record.expiresAt));
		expect(decide(textUpdate(19, 77, code), { telegram: { pending: record } }, later)).toEqual({
			row: { updateId: 19, body: "", handled: true },
			attempt: false,
		});
	});
});
