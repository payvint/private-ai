/**
 * The Telegram intake (ticket 11): the service's only poller. The host calls it once the database and the task runtime are
 * open. With no token file it does nothing, so the service still runs; a bad token or a pairing error is logged by code.
 * Commands are registered with Telegram at each start.
 */
import { join } from "node:path";
import { CONFIG } from "../../config.ts";
import type { Intake, IntakeContext } from "../../host/run.ts";
import { type Api, errorCode, telegramApi } from "./api.ts";
import { readToken } from "./token.ts";
import { handleRow, type Routes } from "./route.ts";
import { startPoller } from "./poll.ts";
import { startSweeper } from "../../intake/questions/sweep.ts";
import { movePairing } from "./pairing-move.ts";
import { keepingHistory } from "./history.ts";

export interface TelegramFolders {
	config: string;
	data: string;
}

const NO_INTAKE: Intake = { pause: () => undefined, resume: () => undefined, stop: async () => undefined };

export async function telegramIntake(context: IntakeContext, folders: TelegramFolders, fetchImpl: typeof fetch = fetch): Promise<Intake> {
	const log = context.log;
	movePairing(context.db, log, folders.config);
	let token: string | undefined;
	try {
		token = readToken(join(folders.config, CONFIG.telegram.tokenFile));
	} catch (error) {
		log.write({ level: "error", component: "telegram", code: errorCode(error) });
		return NO_INTAKE;
	}
	if (token === undefined) {
		log.write({ level: "info", component: "telegram", code: "telegram.no_token" });
		return NO_INTAKE;
	}
	let api: Api;
	try {
		api = telegramApi({ token, host: CONFIG.telegram.apiHost, fetch: fetchImpl });
	} catch (error) {
		log.write({ level: "error", component: "telegram", code: errorCode(error) });
		return NO_INTAKE;
	}
	// Every text the bot sends through the routes (pairing, answers, questions, comment prompts) is kept in the chat history (ticket 49).
	// The workflows' sends are kept by sendKept, and the notify port below is that api without this wrapper, so none is kept twice.
	const routesApi = keepingHistory(api, context.db, context.now);
	const routes: Routes = {
		api: routesApi,
		db: context.db,
		runtime: context.runtime,
		photosFolder: join(folders.data, CONFIG.telegram.photosFolder),
		maxFileBytes: CONFIG.telegram.maxFileBytes,
		onMessage: (incoming) => context.workflows.take(incoming),
	};
	context.ports.notify = (chatId, text, replyTo) => api.sendMessage(chatId, text, { replyTo });
	context.ports.react = (chatId, messageId, emoji) => api.setReaction(chatId, messageId, emoji);
	const poller = startPoller({
		api,
		db: context.db,
		now: context.now,
		log,
		timeoutSeconds: CONFIG.telegram.pollTimeoutSeconds,
		allowedUpdates: CONFIG.telegram.allowedUpdates,
		retryMs: CONFIG.telegram.retryMs,
		maxRetryMs: CONFIG.telegram.maxRetryMs,
		maxAttempts: CONFIG.telegram.maxAttempts,
		handle: (row) => handleRow(routes, row),
	});
	api.setCommands(CONFIG.telegram.commands).catch((error: unknown) => {
		log.write({ level: "warn", component: "telegram", code: errorCode(error) });
	});
	// The questions the tasks ask are sent from here, on an interval, to the paired chat.
	const sweeper = startSweeper({ routes, log, everyMs: CONFIG.intake.sweepMs });
	log.write({ level: "info", component: "telegram", code: "telegram.start" });
	return {
		pause: () => {
			sweeper.pause();
			poller.pause();
		},
		resume: () => {
			sweeper.resume();
			poller.resume();
		},
		stop: async () => {
			await poller.stop();
			await sweeper.stop();
		},
	};
}
