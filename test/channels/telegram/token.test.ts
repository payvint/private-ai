import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { errorCode } from "../../../src/channels/telegram/api.ts";
import { readToken } from "../../../src/channels/telegram/token.ts";

const TOKEN = "123456:SYNTHETIC_TOKEN_ABCDEFGHIJKLMNOP";

describe("the bot token file", () => {
	let folder: string;
	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), "tg-token-"));
	});
	afterEach(() => rmSync(folder, { recursive: true, force: true }));

	it("a missing file means no Telegram", () => {
		expect(readToken(join(folder, "telegram-token"))).toBeUndefined();
	});

	it("reads the token from a private file, trimmed", () => {
		const path = join(folder, "telegram-token");
		writeFileSync(path, `${TOKEN}\n`, { mode: 0o600 });
		chmodSync(path, 0o600);
		expect(readToken(path)).toBe(TOKEN);
	});

	it("refuses a file that others can read, and says so by code only", () => {
		const path = join(folder, "telegram-token");
		writeFileSync(path, TOKEN);
		chmodSync(path, 0o644);
		try {
			readToken(path);
			throw new Error("expected a refusal");
		} catch (error) {
			expect(errorCode(error)).toBe("telegram.token_mode");
			expect(String(error)).not.toContain(TOKEN);
		}
	});

	it("refuses a file that is not shaped like a BotFather token", () => {
		const path = join(folder, "telegram-token");
		writeFileSync(path, "not a token", { mode: 0o600 });
		chmodSync(path, 0o600);
		try {
			readToken(path);
			throw new Error("expected a refusal");
		} catch (error) {
			expect(errorCode(error)).toBe("telegram.token_format");
		}
	});

	it("a path that cannot be read as a file throws its own error", () => {
		const path = join(folder, "telegram-token");
		mkdirSync(path, { mode: 0o700 });
		expect(() => readToken(path)).toThrow();
	});
});
