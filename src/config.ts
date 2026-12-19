/**
 * Where everything lives. Every path to your data, the config and the outbox comes from here, and nowhere else, so the
 * tests can point all of it at a temporary folder (vitest.config.ts).
 *
 * Three environment variables override the defaults:
 *
 * - PRIVATE_AI_ROOT: your private folder, `~/PrivateAI` by default (the names are in config.json). It holds `data/` and `config/`.
 * - PRIVATE_AI_OUTBOX: the outbox, `~/AI_Work/private-ai-live/outbox` by default (the names are in config.json).
 * - PRIVATE_AI_OLLAMA_URL: where local model calls go, the one local queue on localhost by default.
 * - PRIVATE_AI_TMP: the service's temporary folder, `~/PrivateAI/tmp` by default.
 * - PRIVATE_AI_NUTRITION: the nutrition database, `~/AI_Work/private-ai-live/nutrition.db` by default.
 * - PRIVATE_AI_CLAUDE_STEPS: the folder of Claude steps' empty working folders, outside your home folder.
 */
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import configJson from "../config.json" with { type: "json" };

/** The app's one config file (config.json), read at start. */
export const CONFIG = configJson;

/** Local servers listen on this address only. It is a safety rule (CLAUDE.md), so it is code, not config. */
export const LOOPBACK = "127.0.0.1";

export interface Paths {
	/** Your private folder. No coding session can read it. */
	root: string;
	/** The database, the task file, their backups, the app log, photos, and the inbox for your files. */
	data: string;
	database: string;
	tasks: string;
	backups: string;
	logs: string;
	inbox: string;
	/** The bot token, and Claude Code's configuration for private-ai. */
	config: string;
	/** Status and the coding tasks you approved. The only place in `~/AI_Work` the service writes. */
	outbox: string;
	/** The local model's endpoint. */
	ollamaUrl: string;
	/** The service's temporary folder (TMPDIR), in your private folder. */
	tmp: string;
	/** The fixed folder that holds each Claude step's empty working folder. It must stay outside your home folder (ADR 29). */
	claudeSteps: string;
	/** The USDA nutrition database, in the live folder (ADR 12). */
	nutrition: string;
}

export const DEFAULT_OLLAMA_URL = `http://${LOOPBACK}:${CONFIG.network.ollamaPort}`;

type Env = Readonly<Record<string, string | undefined>>;

function absolute(env: Env, name: string, fallback: string): string {
	const value = env[name];
	if (value === undefined || value === "") return fallback;
	if (!isAbsolute(value)) throw new Error(`${name} must be an absolute path`);
	return value;
}

function httpUrl(env: Env, name: string, fallback: string): string {
	const value = env[name];
	if (value === undefined || value === "") return fallback;
	const url = URL.canParse(value) ? new URL(value) : undefined;
	if (url?.protocol !== "http:" && url?.protocol !== "https:") throw new Error(`${name} must be an http or https URL`);
	return value;
}

/** The paths, from the environment and your home folder. */
export function paths(env: Env = process.env, home: string = homedir()): Paths {
	const root = absolute(env, "PRIVATE_AI_ROOT", join(home, CONFIG.folders.privateFolder));
	const data = join(root, CONFIG.folders.data);
	const config = join(root, CONFIG.folders.config);
	return {
		root,
		data,
		database: join(data, CONFIG.files.database),
		tasks: join(data, CONFIG.files.tasks),
		backups: join(data, CONFIG.folders.backups),
		logs: join(data, CONFIG.folders.logs),
		inbox: join(data, CONFIG.folders.inbox),
		config,
		outbox: absolute(env, "PRIVATE_AI_OUTBOX", join(home, CONFIG.folders.aiWork, CONFIG.folders.live, CONFIG.folders.outbox)),
		ollamaUrl: httpUrl(env, "PRIVATE_AI_OLLAMA_URL", DEFAULT_OLLAMA_URL),
		tmp: absolute(env, "PRIVATE_AI_TMP", join(root, CONFIG.folders.tmp)),
		claudeSteps: absolute(env, "PRIVATE_AI_CLAUDE_STEPS", CONFIG.claudeCode.stepsFolder),
		nutrition: absolute(env, "PRIVATE_AI_NUTRITION", join(home, CONFIG.folders.aiWork, CONFIG.folders.live, CONFIG.nutrition.file)),
	};
}
