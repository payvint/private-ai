import { existsSync, mkdirSync, statSync } from "node:fs";
import { recentHistory } from "../../../src/store/history.ts";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import { errorCode } from "../../../src/channels/telegram/api.ts";
import { type Incoming, handleRow, type Routes, sendQuestion } from "../../../src/channels/telegram/route.ts";
import { pairedChat } from "../../../src/channels/telegram/pairing.ts";
import { readPairing } from "../../../src/store/pairing.ts";
import { createTask } from "../../../src/store/tasks.ts";
import { questionLog } from "../../../src/store/questions.ts";
import { modeOf } from "../../helpers.ts";
import type { TgUpdate } from "../../../src/channels/telegram/types.ts";
import {
	callbackUpdate,
	FakeTelegram,
	fakeRuntime,
	photoUpdate,
	testDatabase,
	textUpdate,
} from "./fakes.ts";

const AT = "2026-12-14T10:00:00.000Z";

/** The row the poller would hand to the router for this update. */
function rowOf(update: TgUpdate) {
	return { updateId: update.update_id, body: JSON.stringify({ kind: "update", update }) };
}

describe("routing a saved update", () => {
	let t: ReturnType<typeof testDatabase>;
	let api: FakeTelegram;
	let runtime: ReturnType<typeof fakeRuntime>;
	let incoming: Incoming[];
	let routes: Routes;
	let photosFolder: string;

	beforeEach(() => {
		t = testDatabase();
		api = new FakeTelegram();
		runtime = fakeRuntime();
		incoming = [];
		photosFolder = join(t.folder, "data", "photos");
		routes = {
			api,
			db: t.db,
			runtime: runtime.runtime,
			photosFolder,
			maxFileBytes: 10,
			onMessage: async (event) => {
				incoming.push(event);
			},
		};
		createTask(t.db, { id: "1", plan: {}, at: AT });
	});
	afterEach(() => t.remove());

	/** Asks a question with two choices, sends it to chat 1, and returns its ID and message ID. */
	async function ask(choices = ["Yes", "No"]): Promise<{ question: number; message: number }> {
		const question = questionLog(t.db).asked(1, "ask", "Which?", AT, choices);
		const message = (await sendQuestion(routes, 1, question)) ?? -1;
		return { question, message };
	}

	it("a plain message goes to onMessage with its text and IDs", async () => {
		await handleRow(routes, rowOf(textUpdate(3, 1, "hello")));
		expect(incoming).toEqual([{ updateId: 3, chatId: 1, messageId: 3, text: "hello", command: undefined, photo: undefined, replyTo: undefined, sentAt: "2026-12-15T08:00:00.000Z" }]);
	});

	it("a slash command is passed on by its name", async () => {
		await handleRow(routes, rowOf(textUpdate(4, 1, "/food 2 eggs")));
		expect(incoming[0]?.command).toBe("food");
	});

	it("a message with no text and no photo is still passed on", async () => {
		await handleRow(routes, rowOf({ update_id: 6, message: { message_id: 6, chat: { id: 1 }, date: 1 } }));
		expect(incoming[0]).toMatchObject({ text: undefined, command: undefined });
	});

	it("a button press answers its question through the runtime, and clears the buttons", async () => {
		const { question, message } = await ask();
		expect(api.sent.at(-1)?.markup).toEqual({
			inline_keyboard: [
				[{ text: "Yes", callback_data: `a:${question}:0` }],
				[{ text: "No", callback_data: `a:${question}:1` }],
				[{ text: "Comment", callback_data: `c:${question}` }],
			],
		});
		expect(message).toBeGreaterThan(0);
		await handleRow(routes, rowOf(callbackUpdate(4, 1, `a:${question}:1`)));
		expect(runtime.answers).toEqual([{ task: 1, question, text: "No" }]);
		expect(api.callbacks).toEqual([{ id: "cb4", text: CONFIG.telegram.noteText }]);
		expect(api.cleared).toEqual([{ chatId: 1, messageId: 54 }]);
	});

	it("a button press for an answered question is refused, and the runtime is not called", async () => {
		const { question } = await ask();
		questionLog(t.db).answered(1, question, "Yes", AT);
		await handleRow(routes, rowOf(callbackUpdate(4, 1, `a:${question}:1`)));
		expect(runtime.answers).toEqual([]);
		expect(api.callbacks).toEqual([{ id: "cb4", text: CONFIG.telegram.noAnswerText }]);
	});

	it("a button with an index that is not one of the choices is refused", async () => {
		const { question } = await ask();
		await handleRow(routes, rowOf(callbackUpdate(4, 1, `a:${question}:9`)));
		expect(runtime.answers).toEqual([]);
		expect(api.callbacks[0]?.text).toBe(CONFIG.telegram.noAnswerText);
	});

	it("a button for a question that does not exist is refused", async () => {
		await handleRow(routes, rowOf(callbackUpdate(4, 1, "a:999:0")));
		expect(api.callbacks[0]?.text).toBe(CONFIG.telegram.noAnswerText);
	});

	it("when the runtime refuses an answer, the buttons stay", async () => {
		const refused = fakeRuntime("refused");
		routes.runtime = refused.runtime;
		const { question } = await ask();
		await handleRow(routes, rowOf(callbackUpdate(4, 1, `a:${question}:0`)));
		expect(api.callbacks[0]?.text).toBe(CONFIG.telegram.noAnswerText);
		expect(api.cleared).toEqual([]);
	});

	it("[Comment] sends a reply prompt, and a reply to it is the answer, quoting the reply", async () => {
		const { question } = await ask();
		await handleRow(routes, rowOf(callbackUpdate(5, 1, `c:${question}`)));
		const prompt = api.sent.at(-1);
		expect(prompt?.text).toBe(CONFIG.telegram.commentPromptText);
		expect(prompt?.markup).toEqual({ force_reply: true });
		await handleRow(routes, rowOf(textUpdate(6, 1, "maybe", { reply_to_message: { message_id: prompt?.id ?? 0, chat: { id: 1 } } })));
		expect(runtime.answers).toEqual([{ task: 1, question, text: "maybe" }]);
		expect(api.sent.at(-1)).toMatchObject({ chatId: 1, text: CONFIG.telegram.noteText, replyTo: 6 });
	});

	it("a plain reply to a question counts as a comment on it", async () => {
		const { question, message } = await ask();
		await handleRow(routes, rowOf(textUpdate(7, 1, "neither", { reply_to_message: { message_id: message, chat: { id: 1 } } })));
		expect(runtime.answers).toEqual([{ task: 1, question, text: "neither" }]);
		expect(incoming).toEqual([]);
		expect(recentHistory(t.db, 1, { now: new Date(Date.now() + 60_000), sinceHours: 24 * 365 * 100 }).filter((entry) => entry.fromYou).map((entry) => entry.text)).toEqual(["neither"]);
	});

	it("a reply to a question that is already answered gets the no-answer text", async () => {
		const { question, message } = await ask();
		questionLog(t.db).answered(1, question, "Yes", AT);
		await handleRow(routes, rowOf(textUpdate(8, 1, "late", { reply_to_message: { message_id: message, chat: { id: 1 } } })));
		expect(runtime.answers).toEqual([]);
		expect(api.sent.at(-1)).toMatchObject({ text: CONFIG.telegram.noAnswerText, replyTo: 8 });
	});

	it("a reply to a message that is not a question goes to onMessage", async () => {
		await handleRow(routes, rowOf(textUpdate(9, 1, "about that", { reply_to_message: { message_id: 777, chat: { id: 1 } } })));
		expect(incoming[0]).toMatchObject({ text: "about that", messageId: 9 });
	});

	it("[Comment] for a question that does not exist sends no prompt", async () => {
		await handleRow(routes, rowOf(callbackUpdate(10, 1, "c:999")));
		expect(api.sent).toEqual([]);
		expect(api.callbacks).toEqual([{ id: "cb10", text: undefined }]);
	});

	it("[Comment] for an answered question sends no prompt", async () => {
		const { question } = await ask();
		questionLog(t.db).answered(1, question, "Yes", AT);
		const before = api.sent.length;
		await handleRow(routes, rowOf(callbackUpdate(11, 1, `c:${question}`)));
		expect(api.sent.length).toBe(before);
	});

	it("a button with data this channel does not know is only acknowledged", async () => {
		await handleRow(routes, rowOf(callbackUpdate(12, 1, "zz")));
		expect(api.callbacks).toEqual([{ id: "cb12", text: undefined }]);
	});

	it("a photo is saved under the update ID in the photos folder, privately, and passed on", async () => {
		api.files.set("f1", { path: "photos/file_1.JPG", size: 4 });
		api.downloads.set("photos/file_1.JPG", new Uint8Array([1, 2, 3, 4]));
		await handleRow(routes, rowOf(photoUpdate(8, 1, "f1")));
		const target = join(photosFolder, "8.jpg");
		expect(incoming[0]?.photo).toBe(target);
		expect(existsSync(target)).toBe(true);
		expect(statSync(target).size).toBe(4);
		expect(modeOf(target)).toBe(0o600);
		expect(modeOf(photosFolder)).toBe(0o700);
	});

	it("a photo with no extension is saved without one", async () => {
		mkdirSync(photosFolder, { recursive: true });
		api.files.set("f2", { path: "photos/file", size: undefined });
		api.downloads.set("photos/file", new Uint8Array([1]));
		await handleRow(routes, rowOf(photoUpdate(9, 1, "f2")));
		expect(incoming[0]?.photo).toBe(join(photosFolder, "9"));
	});

	it("a photo over the size limit is refused before the download, by code", async () => {
		api.files.set("f3", { path: "photos/big.jpg", size: 999 });
		try {
			await handleRow(routes, rowOf(photoUpdate(10, 1, "f3")));
			throw new Error("expected a refusal");
		} catch (error) {
			expect(errorCode(error)).toBe("telegram.file_too_big");
		}
		expect(incoming).toEqual([]);
	});

	it("the pairing code from a chat pairs it, and the reply quotes the code", async () => {
		await handleRow(routes, { updateId: 20, body: JSON.stringify({ kind: "pair", chatId: 55, messageId: 19 }) });
		expect(pairedChat(readPairing(t.db))).toBe(55);
		expect(api.sent.at(-1)).toMatchObject({ chatId: 55, text: CONFIG.telegram.pairedText, replyTo: 19 });
	});

	it("a second chat is refused once another is paired, and the first stays paired", async () => {
		await handleRow(routes, { updateId: 21, body: JSON.stringify({ kind: "pair", chatId: 55, messageId: 1 }) });
		await handleRow(routes, { updateId: 22, body: JSON.stringify({ kind: "pair", chatId: 66, messageId: 2 }) });
		expect(pairedChat(readPairing(t.db))).toBe(55);
		expect(api.sent.at(-1)).toMatchObject({ chatId: 66, text: CONFIG.telegram.pairFailedText });
	});

	it("the paired chat sending its code again gets the paired reply", async () => {
		await handleRow(routes, { updateId: 23, body: JSON.stringify({ kind: "pair", chatId: 55, messageId: 1 }) });
		await handleRow(routes, { updateId: 24, body: JSON.stringify({ kind: "pair", chatId: 55, messageId: 2 }) });
		expect(api.sent.at(-1)).toMatchObject({ chatId: 55, text: CONFIG.telegram.pairedText });
	});
});
