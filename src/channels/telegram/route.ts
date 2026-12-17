/**
 * Routes a saved update (ticket 11). A reply to a question, or to a comment prompt, is an answer to that question and goes to
 * its task through the runtime. A button press answers its question; [Comment] opens a reply prompt. A pairing row pairs the
 * chat. Every other message goes to `onMessage`. Each reply quotes the message it answers.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { CONFIG } from "../../config.ts";
import type { Runtime } from "../../core/runtime/types.ts";
import { privateFile, privateFolder } from "../../store/files.ts";
import { type Api, TelegramError } from "./api.ts";
import type { Body } from "./ingest.ts";
import { pairChat, pairedChat } from "./pairing.ts";
import { recordHistory } from "../../store/history.ts";
import { readPairing } from "../../store/pairing.ts";
import { linkOf, questionRow, rememberMessage, type PendingRow } from "./store.ts";
import type { TgCallback, TgMessage, TgUpdate } from "./types.ts";

export interface Incoming {
	updateId: number;
	chatId: number;
	messageId: number;
	text: string | undefined;
	/** The command's name without the slash, when the text starts with one. */
	command: string | undefined;
	/** The local path of the largest photo, when the message has one. */
	photo: string | undefined;
	/** The message this one replies to, when it replies to one. */
	replyTo: number | undefined;
	/** When you sent it, as an ISO string (Telegram's message date). */
	sentAt: string;
}

export interface Routes {
	api: Api;
	db: DatabaseSync;
	runtime: Runtime;
	photosFolder: string;
	maxFileBytes: number;
	onMessage: (incoming: Incoming) => Promise<void>;
}

/** Handles one saved row: a pairing, or an update. Throws on a failure, so the poller counts it and tries again. */
export async function handleRow(routes: Routes, row: PendingRow): Promise<void> {
	const body = JSON.parse(row.body) as Body;
	if (body.kind === "pair") return pairOn(routes, body.chatId, body.messageId);
	return routeUpdate(routes, row.updateId, body.update);
}

async function pairOn(routes: Routes, chatId: number, messageId: number): Promise<void> {
	const paired = pairedChat(readPairing(routes.db));
	if (paired !== undefined && paired !== chatId) {
		await routes.api.sendMessage(chatId, CONFIG.telegram.pairFailedText, { replyTo: messageId });
		return;
	}
	if (paired === undefined) pairChat(routes.db, chatId);
	await routes.api.sendMessage(chatId, CONFIG.telegram.pairedText, { replyTo: messageId });
}

async function routeUpdate(routes: Routes, updateId: number, update: TgUpdate): Promise<void> {
	if (update.callback_query !== undefined) return routeButton(routes, update.callback_query);
	if (update.message !== undefined) return routeMessage(routes, updateId, update.message);
}

async function routeMessage(routes: Routes, updateId: number, message: TgMessage): Promise<void> {
	const chatId = message.chat.id;
	const link = message.reply_to_message === undefined ? undefined : linkOf(routes.db, chatId, message.reply_to_message.message_id);
	if (link !== undefined && message.text !== undefined) {
		// A typed answer never reaches the intake, so it is kept in the chat history here: the router reads it next time (ticket 49).
		recordHistory(routes.db, { chatId, messageId: message.message_id, fromYou: true, text: message.text, at: new Date(message.date * 1000).toISOString() });
		return answerQuestion(routes, { chatId, messageId: message.message_id }, link.questionId, message.text);
	}
	const largest = message.photo?.at(-1);
	const photo = largest === undefined ? undefined : await savePhoto(routes, updateId, largest.file_id);
	await routes.onMessage({
		updateId,
		chatId,
		messageId: message.message_id,
		text: message.text,
		command: commandOf(message.text),
		photo,
		replyTo: message.reply_to_message?.message_id,
		sentAt: new Date(message.date * 1000).toISOString(),
	});
}

async function answerQuestion(routes: Routes, at: { chatId: number; messageId: number }, questionId: number, text: string): Promise<void> {
	const row = questionRow(routes.db, questionId);
	const outcome = row === undefined || row.answered ? "refused" : await routes.runtime.answer(row.task, questionId, text);
	const reply = outcome === "delivered" ? CONFIG.telegram.noteText : CONFIG.telegram.noAnswerText;
	await routes.api.sendMessage(at.chatId, reply, { replyTo: at.messageId });
}

async function routeButton(routes: Routes, callback: TgCallback): Promise<void> {
	const data = callback.data ?? "";
	const choice = /^a:(\d+):(\d+)$/.exec(data);
	if (choice !== null) return pressChoice(routes, callback, Number(choice[1]), Number(choice[2]));
	const comment = /^c:(\d+)$/.exec(data);
	if (comment !== null) return openComment(routes, callback, Number(comment[1]));
	await routes.api.answerCallback(callback.id);
}

async function pressChoice(routes: Routes, callback: TgCallback, questionId: number, index: number): Promise<void> {
	const row = questionRow(routes.db, questionId);
	const choice = row?.choices[index];
	if (row === undefined || choice === undefined || row.answered) {
		await routes.api.answerCallback(callback.id, CONFIG.telegram.noAnswerText);
		return;
	}
	const outcome = await routes.runtime.answer(row.task, questionId, choice);
	await routes.api.answerCallback(callback.id, outcome === "delivered" ? CONFIG.telegram.noteText : CONFIG.telegram.noAnswerText);
	if (outcome === "delivered" && callback.message !== undefined) {
		await routes.api.clearButtons(callback.message.chat.id, callback.message.message_id);
	}
}

async function openComment(routes: Routes, callback: TgCallback, questionId: number): Promise<void> {
	const row = questionRow(routes.db, questionId);
	if (callback.message !== undefined && row !== undefined && !row.answered) {
		const chatId = callback.message.chat.id;
		const prompt = await routes.api.sendMessage(chatId, CONFIG.telegram.commentPromptText, { markup: { force_reply: true } });
		rememberMessage(routes.db, chatId, prompt, questionId, "comment");
	}
	await routes.api.answerCallback(callback.id);
}

async function savePhoto(routes: Routes, updateId: number, fileId: string): Promise<string> {
	const file = await routes.api.filePath(fileId);
	if (file.size !== undefined && file.size > routes.maxFileBytes) throw new TelegramError("telegram.file_too_big");
	const bytes = await routes.api.download(file.path, routes.maxFileBytes);
	privateFolder(routes.photosFolder);
	const target = join(routes.photosFolder, `${updateId}${extensionOf(file.path)}`);
	writeFileSync(target, bytes, { mode: 0o600 });
	privateFile(target);
	return target;
}

function extensionOf(path: string): string {
	const extension = /\.([a-z0-9]{1,5})$/i.exec(path)?.[1];
	return extension === undefined ? "" : `.${extension.toLowerCase()}`;
}

function commandOf(text: string | undefined): string | undefined {
	return text?.match(/^\/([a-z0-9_]+)/)?.[1];
}

/** Sends a question: its choices as buttons, one per row, and [Comment]. Its message is remembered as the question's. */
export async function sendQuestion(routes: Routes, chatId: number, questionId: number, replyTo?: number): Promise<number | undefined> {
	const row = questionRow(routes.db, questionId);
	if (row === undefined || row.answered) return undefined;
	const choices = row.choices.map((label, index) => [{ text: label, callback_data: `a:${questionId}:${index}` }]);
	const markup = { inline_keyboard: [...choices, [{ text: "Comment", callback_data: `c:${questionId}` }]] };
	const messageId = await routes.api.sendMessage(chatId, row.question, { markup, replyTo });
	rememberMessage(routes.db, chatId, messageId, questionId, "question");
	return messageId;
}
