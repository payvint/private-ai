import type { DatabaseSync } from "node:sqlite";
import { MemoryStorage } from "@earendil-works/pi-durable";
import { openRuntime } from "../../src/core/runtime/durable.ts";
import type { Runtime } from "../../src/core/runtime/types.ts";
import type { LocalChat, LocalClient } from "../../src/models/ollama.ts";
import { sweepQuestions } from "../../src/intake/questions/sweep.ts";
import type { Inbound } from "../../src/intake/take.ts";
import { questionLog } from "../../src/store/questions.ts";
import { workflowsOf, type Workflows } from "../../src/workflows/core/index.ts";
import type { WorkflowModule } from "../../src/workflows/core/module.ts";
import type { AppEvent } from "../../src/log/app-log.ts";
import { fakeLog, testDatabase, waitFor } from "../channels/telegram/fakes.ts";
import { type Reaction, type Sent, fakeChat, fakeClock, gatewayFor, localModel } from "./fakes.ts";

export { waitFor };

export const START = Date.UTC(2026, 11, 15, 8, 0, 0);

export interface Harness {
	db: DatabaseSync;
	/** The messages the bot sent, in order. */
	sent: Sent[];
	/** The reactions the bot set on messages, in order. */
	reactions: Reaction[];
	calls: LocalChat[];
	/** The events the workflows wrote to the app log, in order. */
	logEvents: AppEvent[];
	workflows: Workflows;
	runtime: () => Runtime;
	advance: (ms: number) => Promise<void>;
	/** Opens a new runtime over the same storage, as a restart does. The old one is dropped, not closed: closing it closes the storage. */
	reopen: () => Promise<void>;
	sweep: () => Promise<number>;
	message: (messageId: number, text: string | undefined, extra?: Partial<Inbound>) => Inbound;
	decisions: (kind: string) => Array<{ task: string | null; detail: Record<string, unknown> }>;
	/** Closes the runtime and the database, and removes the temporary folder. */
	close: () => Promise<void>;
}

/** A part of the router's answer, as the model gives it: its workflow and its words. */
export function part(kind: string, text: string) {
	return { kind, text };
}

/** The schema's property names of a local call: the router's call has "sure", the reader's "actions", a reply's "reply". */
export function shapeOf(chat: LocalChat): string[] {
	return Object.keys((chat.schema as { properties?: Record<string, unknown> } | undefined)?.properties ?? {});
}

/**
 * A local model that answers each call by its schema, not by its wording: the router's answers, the reader's actions and a trend reply,
 * each from its own queue. Every call is kept in `seen`, so a test can read what the model was given.
 */
export function byShape(route: object[], reader: object[], seen: LocalChat[] = []): LocalClient {
	return async (chat) => {
		seen.push(chat);
		const shape = shapeOf(chat);
		const next = shape.includes("reply") ? { reply: "Here is your trend." } : shape.includes("sure") ? route.shift() : reader.shift();
		return { text: JSON.stringify(next ?? ""), request: {}, response: {}, tokens: {}, truncated: false };
	};
}

/** The reader's answer: its actions, each with the words it is based on. Each action is sure unless the test says it is not. */
export const actions = (...list: Array<Record<string, unknown>>) => ({ actions: list.map((action) => ({ sure: true, ...action })) });

/** The local calls that are router calls, in order. */
export function routeCalls(seen: LocalChat[]): LocalChat[] {
	return seen.filter((chat) => shapeOf(chat).includes("sure"));
}

/**
 * The workflows on a real runtime over a temporary database, with a recording chat. The local model answers in order from the
 * replies given, or is the given client (the eval runs the real one, scripts/eval-intake.ts). `zone` is the local day's zone
 * (default: the Mac's). `options.nutrition` is the food list, when a test has one (ticket 16). `options.modules` is the list of
 * workflows, when a test adds one (default: every workflow).
 */
export async function harness(
	replies: Array<object | string> | LocalClient,
	zone?: string,
	options: { nutrition?: DatabaseSync; modules?: readonly WorkflowModule[] } = {},
): Promise<Harness> {
	const scratch = testDatabase();
	const db = scratch.db;
	const chat = fakeChat();
	const model = Array.isArray(replies) ? localModel(replies) : { local: replies, calls: [] as LocalChat[] };
	const timer = fakeClock(START);
	let open: Runtime | undefined;
	const runtime = (): Runtime => {
		if (open === undefined) throw new Error("not open in this test");
		return open;
	};
	const log = fakeLog();
	const workflows = workflowsOf(
		{ db, log, now: () => new Date(timer.now()), ports: { notify: chat.notify, react: chat.react }, runtime, zone, nutrition: () => options.nutrition },
		() => gatewayFor(db, model.local, () => new Date(timer.now())),
		options.modules,
	);
	const storage = new MemoryStorage();
	const start = () => openRuntime(storage, { kinds: [...workflows.kinds], questions: questionLog(db), clock: timer.clock });
	open = await start();
	return {
		reopen: async () => {
			open = await start();
		},
		db,
		sent: chat.sent,
		reactions: chat.reactions,
		calls: model.calls,
		logEvents: log.events,
		workflows,
		runtime: () => runtime(),
		advance: timer.advance,
		sweep: () =>
			sweepQuestions({ api: chat.api, db, runtime: runtime(), photosFolder: "", maxFileBytes: 0, onMessage: async () => undefined }, 1),
		message: (messageId, text, extra = {}) => ({ chatId: 1, messageId, text, command: undefined, replyTo: undefined, sentAt: new Date(timer.now()).toISOString(), ...extra }),
		decisions: (kind) =>
			db.prepare("SELECT task_id, detail FROM decisions WHERE kind = ? ORDER BY id").all(kind).map((row) => ({
				task: row.task_id === null ? null : String(row.task_id),
				detail: JSON.parse(String(row.detail)) as Record<string, unknown>,
			})),
		close: async () => {
			await open?.close();
			scratch.remove();
		},
	};
}
