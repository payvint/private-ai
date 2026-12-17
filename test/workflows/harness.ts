import type { DatabaseSync } from "node:sqlite";
import { MemoryStorage } from "@earendil-works/pi-durable";
import { openRuntime } from "../../src/core/runtime/durable.ts";
import type { Runtime } from "../../src/core/runtime/types.ts";
import type { LocalChat, LocalClient } from "../../src/models/ollama.ts";
import { sweepQuestions } from "../../src/intake/sweep.ts";
import type { Inbound } from "../../src/intake/take.ts";
import { questionLog } from "../../src/store/questions.ts";
import { workflowsOf, type Workflows } from "../../src/workflows/index.ts";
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
	workflows: Workflows;
	runtime: () => Runtime;
	advance: (ms: number) => Promise<void>;
	sweep: () => Promise<number>;
	message: (messageId: number, text: string | undefined, extra?: Partial<Inbound>) => Inbound;
	decisions: (kind: string) => Array<{ task: string | null; detail: Record<string, unknown> }>;
	/** Closes the runtime and the database, and removes the temporary folder. */
	close: () => Promise<void>;
}

export function part(kind: string, text: string, extra: Record<string, unknown> = {}) {
	return { kind, text, fromDraft: false, ...extra };
}

/**
 * The workflows on a real runtime over a temporary database, with a recording chat. The local model answers in order from the
 * replies given, or is the given client (the eval runs the real one, scripts/eval-intake.ts).
 */
export async function harness(replies: Array<object | string> | LocalClient): Promise<Harness> {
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
	const workflows = workflowsOf(
		{ db, log: fakeLog(), now: () => new Date(timer.now()), ports: { notify: chat.notify, react: chat.react }, runtime },
		() => gatewayFor(db, model.local, () => new Date(timer.now())),
	);
	open = await openRuntime(new MemoryStorage(), { kinds: [...workflows.kinds], questions: questionLog(db), clock: timer.clock });
	return {
		db,
		sent: chat.sent,
		reactions: chat.reactions,
		calls: model.calls,
		workflows,
		runtime: () => runtime(),
		advance: timer.advance,
		sweep: () =>
			sweepQuestions({ api: chat.api, db, runtime: runtime(), settingsPath: "", photosFolder: "", maxFileBytes: 0, onMessage: async () => undefined }, 1),
		message: (messageId, text, extra = {}) => ({ chatId: 1, messageId, text, command: undefined, replyTo: undefined, ...extra }),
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
