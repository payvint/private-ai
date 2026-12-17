import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import { pairChat } from "../../../src/channels/telegram/pairing.ts";
import { type TelegramFolders, telegramIntake } from "../../../src/channels/telegram/intake.ts";
import type { TgUpdate } from "../../../src/channels/telegram/types.ts";
import type { Inbound } from "../../../src/intake/take.ts";
import { fakeLog, fakeRuntime, testDatabase, textUpdate, waitFor } from "./fakes.ts";

/** A synthetic token, shaped like BotFather's. */
const TOKEN = "123456:SYNTHETIC_TOKEN_ABCDEFGHIJKLMNOP";
const NOW = () => new Date("2026-12-14T10:00:00.000Z");

interface Seen {
	url: string;
	body: Record<string, unknown>;
}

/**
 * A fake Telegram over fetch. Each getUpdates call takes the next batch; a failing reply can be set for setMyCommands.
 * It yields once per call, as a real network call would, so the poll loop lets the test's timers run.
 */
function telegramFetch(batches: TgUpdate[][], commandsFail = false): { fetch: typeof fetch; seen: Seen[] } {
	const seen: Seen[] = [];
	const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
		const url = String(input);
		const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
		seen.push({ url, body });
		await new Promise((resolve) => setTimeout(resolve, 1));
		if (url.endsWith("/setMyCommands") && commandsFail) {
			return new Response(JSON.stringify({ ok: false, error_code: 400 }), { status: 400 });
		}
		if (url.endsWith("/getUpdates")) {
			const batch = batches.shift() ?? [];
			return new Response(JSON.stringify({ ok: true, result: batch }), { status: 200 });
		}
		if (url.endsWith("/sendMessage")) {
			return new Response(JSON.stringify({ ok: true, result: { message_id: 900 } }), { status: 200 });
		}
		return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
	};
	return { fetch: fetchFn as typeof fetch, seen };
}

describe("the Telegram intake", () => {
	let t: ReturnType<typeof testDatabase>;
	let folders: TelegramFolders;
	let log: ReturnType<typeof fakeLog>;
	let runtime: ReturnType<typeof fakeRuntime>;

	beforeEach(() => {
		t = testDatabase();
		folders = { config: join(t.folder, "config"), settings: join(t.folder, "config", "settings.json"), data: join(t.folder, "data") };
		mkdirSync(folders.config, { recursive: true });
		log = fakeLog();
		runtime = fakeRuntime();
	});
	afterEach(() => t.remove());

	// The workflows record each message they are handed; the intake's own work is the poll, the handoff and the sweep.
	const taken: Inbound[] = [];
	const context = () => ({
		db: t.db,
		runtime: runtime.runtime,
		log,
		now: NOW,
		workflows: { kinds: [], take: async (message: Inbound) => void taken.push(message) },
		ports: {},
	});

	function writeToken(mode: number, value = TOKEN): void {
		const path = join(folders.config, CONFIG.telegram.tokenFile);
		writeFileSync(path, value);
		chmodSync(path, mode);
	}

	it("without a token file the intake does nothing, and logs that Telegram is off", async () => {
		const fetch = telegramFetch([]);
		const intake = await telegramIntake(context(), folders, fetch.fetch);
		intake.pause();
		intake.resume();
		await intake.stop();
		expect(fetch.seen).toEqual([]);
		expect(log.events).toEqual([{ level: "info", component: "telegram", code: "telegram.no_token" }]);
	});

	it("a token file that others can read is refused, by code only", async () => {
		writeToken(0o644);
		const fetch = telegramFetch([]);
		const intake = await telegramIntake(context(), folders, fetch.fetch);
		await intake.stop();
		expect(fetch.seen).toEqual([]);
		expect(log.events[0]?.code).toBe("telegram.token_mode");
	});

	it("a token that is not shaped like one is refused", async () => {
		writeToken(0o600, "not a token");
		const intake = await telegramIntake(context(), folders, telegramFetch([]).fetch);
		await intake.stop();
		expect(log.events[0]?.code).toBe("telegram.token_format");
	});

	it("a token path that cannot be read as a file is logged by its code, and the intake does nothing", async () => {
		mkdirSync(join(folders.config, CONFIG.telegram.tokenFile), { mode: 0o700 });
		const fetch = telegramFetch([]);
		const intake = await telegramIntake(context(), folders, fetch.fetch);
		await intake.stop();
		expect(fetch.seen).toEqual([]);
		expect(log.events[0]).toMatchObject({ level: "error", code: "telegram.failed" });
	});

	it("with a token, it registers the commands, polls, and hands a paired chat's message to the workflows", async () => {
		writeToken(0o600);
		pairChat(folders.settings, 1);
		const fetch = telegramFetch([[textUpdate(10, 1, "hello")]]);
		const intake = await telegramIntake(context(), folders, fetch.fetch);
		intake.pause();
		intake.resume();
		await waitFor(() => taken.length > 0);
		await intake.stop();
		const commands = fetch.seen.find((call) => call.url.endsWith("/setMyCommands"));
		expect(commands?.body.commands).toHaveLength(CONFIG.telegram.commands.length);
		expect(taken[0]).toMatchObject({ chatId: 1, messageId: 10, text: "hello", replyTo: undefined });
		expect(log.events.map((event) => event.code)).toContain("telegram.start");
	});

	it("a reaction the workflows set goes out as a Telegram reaction on that message", async () => {
		writeToken(0o600);
		const fetch = telegramFetch([]);
		const ctx = context();
		const intake = await telegramIntake(ctx, folders, fetch.fetch);
		const react = (ctx.ports as { react?: (chatId: number, messageId: number, emoji: string) => Promise<void> }).react;
		await react?.(1, 10, "👌");
		await intake.stop();
		const call = fetch.seen.find((item) => item.url.endsWith("/setMessageReaction"));
		expect(call?.body).toEqual({ chat_id: 1, message_id: 10, reaction: [{ type: "emoji", emoji: "👌" }] });
	});

	it("a refused command registration is logged, and polling goes on", async () => {
		writeToken(0o600);
		const fetch = telegramFetch([], true);
		const intake = await telegramIntake(context(), folders, fetch.fetch);
		await waitFor(() => log.events.some((event) => event.code === "telegram.api.400"));
		await intake.stop();
	});

	it("the poll sees no update from a chat that is not paired, and answers nothing", async () => {
		writeToken(0o600);
		const fetch = telegramFetch([[textUpdate(11, 42, "hi from a stranger") as TgUpdate]]);
		const intake = await telegramIntake(context(), folders, fetch.fetch);
		await waitFor(() => fetch.seen.some((call) => call.url.endsWith("/getUpdates")));
		await intake.stop();
		expect(fetch.seen.some((call) => call.url.endsWith("/sendMessage"))).toBe(false);
	});
});
