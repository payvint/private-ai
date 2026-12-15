/**
 * Sends the questions that no Telegram message carries yet (architecture, section 4). A question is a reply to the message its
 * task read or started from, when it has one. A failed send is left for the next sweep, since the question stays unsent.
 */
import { errorCode } from "../channels/telegram/api.ts";
import { pairedChat, readSettings } from "../channels/telegram/pairing.ts";
import { sendQuestion, type Routes } from "../channels/telegram/route.ts";
import type { AppLog } from "../log/app-log.ts";
import { originOf } from "../store/origins.ts";
import { unsentQuestions } from "../store/questions.ts";

/** Sends every unsent question to the chat, oldest first. Returns how many it sent. */
export async function sweepQuestions(routes: Routes, chatId: number): Promise<number> {
	let sent = 0;
	for (const question of unsentQuestions(routes.db)) {
		const origin = originOf(routes.db, question.task);
		const messageId = await sendQuestion(routes, chatId, question.id, origin?.messageId);
		if (messageId !== undefined) sent += 1;
	}
	return sent;
}

/** Sends the questions to the paired chat, when one is paired. Returns how many were sent (none when no chat is paired). */
export async function sweepPaired(routes: Routes, settingsPath: string): Promise<number> {
	const chatId = pairedChat(readSettings(settingsPath));
	return chatId === undefined ? 0 : sweepQuestions(routes, chatId);
}

export interface SweepOptions {
	routes: Routes;
	settingsPath: string;
	log: AppLog;
	everyMs: number;
}

export interface Sweeper {
	pause(): void;
	resume(): void;
	stop(): Promise<void>;
}

/**
 * Runs the sweep on an interval, one sweep at a time, and none while paused. A failed sweep is logged; the next tick tries
 * again, since the question it failed on is still unsent. `stop` waits for the sweep in flight.
 */
export function startSweeper(options: SweepOptions): Sweeper {
	let paused = false;
	let busy: Promise<void> | undefined;
	const sweep = (): void => {
		if (paused || busy !== undefined) return;
		busy = sweepPaired(options.routes, options.settingsPath)
			.then(() => undefined)
			.catch((error: unknown) => {
				options.log.write({ level: "warn", component: "intake", code: errorCode(error) });
			})
			.finally(() => {
				busy = undefined;
			});
	};
	const timer = setInterval(sweep, options.everyMs);
	timer.unref();
	return {
		pause: () => {
			paused = true;
		},
		resume: () => {
			paused = false;
		},
		stop: async () => {
			clearInterval(timer);
			await busy;
		},
	};
}
