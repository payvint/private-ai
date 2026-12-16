/**
 * Fakes for the workflow tests: a Telegram that records what it is sent, a local model that answers in order, a clock the test
 * moves, and gateway options whose Claude side throws if a test reaches it. Nothing here touches a network or a real model.
 */
import type { DatabaseSync } from "node:sqlite";
import { CONFIG } from "../../src/config.ts";
import type { Api } from "../../src/channels/telegram/api.ts";
import type { RuntimeClock } from "../../src/core/runtime/durable.ts";
import type { GatewayOptions } from "../../src/models/gateway.ts";
import type { LocalChat, LocalClient } from "../../src/models/ollama.ts";
import { scaleFrom, tableFrom } from "../../src/models/table.ts";
import { fakeLog } from "../channels/telegram/fakes.ts";

export interface Sent {
	chatId: number;
	text: string;
	replyTo: number | undefined;
	markup: unknown;
}

/** A reaction a bot set on a message. */
export interface Reaction {
	chatId: number;
	messageId: number;
	emoji: string;
}

/** A chat that records every message sent and every reaction set. Each send returns a new message ID. */
export function fakeChat(): {
	sent: Sent[];
	reactions: Reaction[];
	api: Api;
	notify: (chatId: number, text: string, replyTo: number) => Promise<number>;
	react: (chatId: number, messageId: number, emoji: string) => Promise<void>;
} {
	const sent: Sent[] = [];
	const reactions: Reaction[] = [];
	const send = async (chatId: number, text: string, options: { replyTo?: number; markup?: unknown } = {}): Promise<number> => {
		sent.push({ chatId, text, replyTo: options.replyTo, markup: options.markup });
		return 1000 + sent.length;
	};
	return {
		sent,
		reactions,
		api: { sendMessage: send } as unknown as Api,
		notify: (chatId, text, replyTo) => send(chatId, text, { replyTo }),
		react: async (chatId, messageId, emoji) => {
			reactions.push({ chatId, messageId, emoji });
		},
	};
}

/**
 * A local model that answers with the given replies, one per call, in order. A string is sent as the reply's text as it is;
 * an object is sent as JSON. When the replies run out, the reply is empty, which the gateway counts as a failure.
 */
export function localModel(replies: Array<object | string>): { local: LocalClient; calls: LocalChat[] } {
	const calls: LocalChat[] = [];
	const local: LocalClient = async (chat) => {
		calls.push(chat);
		const next = replies.shift();
		const text = typeof next === "string" ? next : next === undefined ? "" : JSON.stringify(next);
		return { text, request: {}, response: {}, tokens: {}, truncated: false };
	};
	return { local, calls };
}

/** Gateway options over the given database, with the local model. The Claude side is unusable here by design. */
export function gatewayFor(db: DatabaseSync, local: LocalClient, now: () => Date): GatewayOptions {
	const scale = scaleFrom(CONFIG.models.claude);
	const unused = (): never => {
		throw new Error("no Claude call in these tests");
	};
	return {
		db,
		table: tableFrom(CONFIG.models.table, scale),
		scale,
		monthlyCapUsd: CONFIG.models.claude.monthlyCapUsd,
		localModel: CONFIG.models.local.text,
		local,
		claude: { query: unused, startProxy: unused, newFolder: unused, releaseFolder: unused, user: "tester" } as unknown as GatewayOptions["claude"],
		log: fakeLog(),
		now,
	};
}

/** A clock the test moves: timers the runtime sets run when the clock passes them. */
export function fakeClock(start: number): { clock: RuntimeClock; now: () => number; advance: (ms: number) => Promise<void> } {
	let now = start;
	let timers: Array<{ at: number; run: () => void; cancelled: boolean }> = [];
	const clock: RuntimeClock = {
		now: () => now,
		setTimer: (run, delayMs) => {
			const timer = { at: now + delayMs, run, cancelled: false };
			timers.push(timer);
			return () => {
				timer.cancelled = true;
			};
		},
	};
	const advance = async (ms: number): Promise<void> => {
		now += ms;
		const due = timers.filter((timer) => !timer.cancelled && timer.at <= now);
		timers = timers.filter((timer) => timer.at > now);
		for (const timer of due) {
			timer.cancelled = true;
			timer.run();
		}
		for (let i = 0; i < 50; i++) await new Promise((resolve) => setImmediate(resolve));
	};
	return { clock, now: () => now, advance };
}
