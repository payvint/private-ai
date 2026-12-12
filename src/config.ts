/**
 * Where everything lives. Every path to your data, the config and the outbox comes from here, and nowhere else, so the
 * tests can point all of it at a temporary folder (vitest.config.ts). Architecture, section 2.
 *
 * Three environment variables override the defaults:
 *
 * - PRIVATE_AI_ROOT: your private folder, `~/PrivateAI` by default. It holds `data/` and `config/`.
 * - PRIVATE_AI_OUTBOX: the outbox, `~/AI_Work/private-ai-live/outbox` by default.
 * - PRIVATE_AI_OLLAMA_URL: where local model calls go, the one local queue on localhost by default.
 */
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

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
	/** Secrets, the service's settings, and Claude Code's configuration for private-ai. */
	config: string;
	/** The one config file. */
	settings: string;
	/** Status and the coding tasks you approved. The only place in `~/AI_Work` the service writes. */
	outbox: string;
	/** The local model's endpoint. */
	ollamaUrl: string;
}

export const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";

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
	const root = absolute(env, "PRIVATE_AI_ROOT", join(home, "PrivateAI"));
	const data = join(root, "data");
	const config = join(root, "config");
	return {
		root,
		data,
		database: join(data, "private-ai.db"),
		tasks: join(data, "tasks.db"),
		backups: join(data, "backups"),
		logs: join(data, "logs"),
		inbox: join(data, "inbox"),
		config,
		settings: join(config, "settings.json"),
		outbox: absolute(env, "PRIVATE_AI_OUTBOX", join(home, "AI_Work", "private-ai-live", "outbox")),
		ollamaUrl: httpUrl(env, "PRIVATE_AI_OLLAMA_URL", DEFAULT_OLLAMA_URL),
	};
}
