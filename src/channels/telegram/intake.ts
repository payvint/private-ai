/**
 * The Telegram intake (ticket 11): the service's only poller. The host calls it once the database and the task runtime are
 * open. With no token file it does nothing, so the service still runs; a bad token or a settings error is logged by code.
 * Commands are registered with Telegram at each start.
 */
import { join } from "node:path";
import { CONFIG } from "../../config.ts";
import type { Intake, IntakeContext } from "../../host/run.ts";
import { type Api, errorCode, telegramApi } from "./api.ts";
import { readToken } from "./token.ts";
import { handleRow, type Incoming, type Routes } from "./route.ts";
import { startPoller } from "./poll.ts";

export interface TelegramFolders {
	config: string;
	settings: string;
	data: string;
}

const NO_INTAKE: Intake = { pause: () => undefined, resume: () => undefined, stop: async () => undefined };

export async function telegramIntake(context: IntakeContext, folders: TelegramFolders, fetchImpl: typeof fetch = fetch): Promise<Intake> {
	const log = context.log;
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
	const routes: Routes = {
		api,
		db: context.db,
		runtime: context.runtime,
		settingsPath: folders.settings,
		photosFolder: join(folders.data, CONFIG.telegram.photosFolder),
		maxFileBytes: CONFIG.telegram.maxFileBytes,
		onMessage: (incoming: Incoming) =>
			api.sendMessage(incoming.chatId, CONFIG.telegram.ackText, { replyTo: incoming.messageId }).then(() => undefined),
	};
	const poller = startPoller({
		api,
		db: context.db,
		settingsPath: folders.settings,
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
	log.write({ level: "info", component: "telegram", code: "telegram.start" });
	return {
		pause: () => poller.pause(),
		resume: () => poller.resume(),
		stop: () => poller.stop(),
	};
}
