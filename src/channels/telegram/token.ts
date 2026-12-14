/**
 * Reads the bot token from your config folder (the file named in config.json). It must be private (mode 0600, no group or
 * other access) and look like a BotFather token. A missing file means no Telegram: the service runs without it.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { TelegramError } from "./api.ts";

const SHAPE = /^\d+:[A-Za-z0-9_-]+$/;

export function readToken(path: string): string | undefined {
	if (!existsSync(path)) return undefined;
	if ((statSync(path).mode & 0o077) !== 0) throw new TelegramError("telegram.token_mode");
	const token = readFileSync(path, "utf8").trim();
	if (!SHAPE.test(token)) throw new TelegramError("telegram.token_format");
	return token;
}
