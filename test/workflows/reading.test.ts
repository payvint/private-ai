import { MemoryStorage } from "@earendil-works/pi-durable";
import { afterEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { openRuntime } from "../../src/core/runtime/durable.ts";
import type { Runtime } from "../../src/core/runtime/types.ts";
import { sweepQuestions } from "../../src/intake/sweep.ts";
import type { Inbound } from "../../src/intake/take.ts";
import { questionLog } from "../../src/store/questions.ts";
import { createTask } from "../../src/store/tasks.ts";
import { recordMessage } from "../../src/store/origins.ts";
import { noWorkflows, workflowsOf, type Workflows } from "../../src/workflows/index.ts";
import { fakeLog, testDatabase, waitFor } from "../channels/telegram/fakes.ts";
import { type Sent, fakeChat, fakeClock, gatewayFor, localModel } from "./fakes.ts";
import type { DatabaseSync } from "node:sqlite";
import type { LocalChat } from "../../src/models/ollama.ts";

const START = Date.UTC(2026, 11, 15, 8, 0, 0);

interface Harness {
	db: DatabaseSync;
	sent: Sent[];
	calls: LocalChat[];
	workflows: Workflows;
	runtime: () => Runtime;
	advance: (ms: number) => Promise<void>;
	sweep: () => Promise<number>;
	message: (messageId: number, text: string | undefined, extra?: Partial<Inbound>) => Inbound;
	decisions: (kind: string) => Array<{ task: string | null; detail: Record<string, unknown> }>;
}

function part(kind: string, text: string, extra: Record<string, unknown> = {}) {
	return { kind, text, fromDraft: false, ...extra };
}

/** The workflows on a real runtime over a temporary database, with a recording chat and a local model that answers in order. */
async function harness(replies: Array<object | string>): Promise<Harness> {
	const scratch = testDatabase();
	const db = scratch.db;
	const chat = fakeChat();
	const model = localModel(replies);
	const timer = fakeClock(START);
	let open: Runtime | undefined;
	const runtime = (): Runtime => {
		if (open === undefined) throw new Error("not open in this test");
		return open;
	};
	const workflows = workflowsOf(
		{ db, log: fakeLog(), now: () => new Date(timer.now()), ports: { notify: chat.notify }, runtime },
		() => gatewayFor(db, model.local, () => new Date(timer.now())),
	);
	open = await openRuntime(new MemoryStorage(), { kinds: [...workflows.kinds], questions: questionLog(db), clock: timer.clock });
	return {
		db,
		sent: chat.sent,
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
	};
}

describe("the reading workflow, run on a real runtime", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	it("a weight with a clear reading is one part, and the part replies to the message", async () => {
		h = await harness([{ sure: true, parts: [part("weight", "70.2 kg", { value: 70.2, unit: "kg", fromDraft: true })], alternatives: [] }]);
		await h.workflows.take(h.message(10, "70.2 kg today"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ chatId: 1, text: "Noted (weight).", replyTo: 10 });
		expect(h.decisions("binding")).toEqual([{ task: null, detail: { rule: "read", chatId: 1, messageId: 10 } }]);
		const manifest = JSON.parse(String(h.db.prepare("SELECT manifest FROM calls").get()?.manifest)) as { moment: string; parts: Array<{ name: string }> };
		expect(manifest.moment).toBe("start");
		expect(manifest.parts.map((part) => part.name)).toEqual(["rules", "tools", "needs", "brief", "goal"]);
		expect(h.decisions("reading")[0]?.detail).toMatchObject({ status: "split" });
		expect(h.decisions("overrule")).toEqual([]);
	});

	it("the tuna case: the model reads a question, the weight in code's draft is overruled, and the overrule is logged", async () => {
		const text = "is it possible to buy tuna with 90 kg of weight for my birthday";
		h = await harness([{ sure: true, parts: [part("question or request", text)], alternatives: [] }]);
		await h.workflows.take(h.message(11, text));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: "Noted (question or request).", replyTo: 11 });
		expect(h.decisions("overrule")).toEqual([
			{ task: expect.any(String) as unknown as string, detail: { code: "weight 90 kg", model: "question or request", text: "90 kg" } },
		]);
	});

	it("a message the model is not sure of asks with its two readings as buttons, sent as a reply to the message", async () => {
		h = await harness([
			{
				sure: false,
				parts: [],
				alternatives: [
					{ label: "log the meal and answer the question", parts: [part("food", "2 eggs and toast"), part("question or request", "is that enough protein?")] },
					{ label: "only answer the question", parts: [part("question or request", "is that enough protein?")] },
				],
			},
		]);
		await h.workflows.take(h.message(12, "2 eggs and toast, is that enough protein?"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		expect(await h.sweep()).toBe(1);
		expect(h.sent).toHaveLength(1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.intake.unsureText, replyTo: 12 });
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("log the meal and answer the question");
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("Comment");
	});

	it("a button picks its reading, and each part of that reading replies to the message", async () => {
		h = await harness([
			{
				sure: false,
				parts: [],
				alternatives: [
					{ label: "log the meal and answer the question", parts: [part("food", "2 eggs and toast"), part("question or request", "is that enough protein?")] },
					{ label: "only answer the question", parts: [part("question or request", "is that enough protein?")] },
				],
			},
		]);
		await h.workflows.take(h.message(12, "2 eggs and toast, is that enough protein?"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		expect(await h.runtime().answer(Number(question?.task_id), Number(question?.id), "log the meal and answer the question")).toBe("delivered");
		await waitFor(() => h.sent.length === 3);
		expect(h.sent.slice(1).map((item) => [item.text, item.replyTo])).toEqual([
			["Noted (food).", 12],
			["Noted (question or request).", 12],
		]);
	});

	it("a comment is read once more, as the answer, and is not asked again", async () => {
		h = await harness([
			{ sure: false, parts: [], alternatives: [{ label: "a", parts: [part("food", "x")] }, { label: "b", parts: [part("feedback", "x")] }] },
			{ sure: true, parts: [part("food", "2 eggs")], alternatives: [] },
		]);
		await h.workflows.take(h.message(13, "eggs and maybe a question"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		await h.runtime().answer(Number(question?.task_id), Number(question?.id), "I meant the eggs only");
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Noted (food).", replyTo: 13 });
		expect(h.sent.filter((item) => item.markup !== undefined)).toHaveLength(1);
		expect(h.calls.length).toBe(2);
		expect(h.calls[1]?.items.map((item) => item.text).join("\n")).toContain("Your answer: I meant the eggs only");
	});

	it("a comment that is still unclear ends the reading with the still-unsure text, and asks nothing more", async () => {
		const unclear = { sure: false, parts: [], alternatives: [{ label: "a", parts: [part("food", "x")] }, { label: "b", parts: [part("feedback", "x")] }] };
		h = await harness([unclear, unclear]);
		await h.workflows.take(h.message(14, "something unclear"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		await h.runtime().answer(Number(question?.task_id), Number(question?.id), "still not clear");
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: CONFIG.intake.stillUnsureText, replyTo: 14 });
		expect(h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n).toBe(1);
	});

	it("a reading the model cannot give is reported, and nothing is logged as a reading", async () => {
		h = await harness(["this is not the schema"]);
		await h.workflows.take(h.message(15, "70 kg"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.intake.readFailedText, replyTo: 15 });
		expect(h.decisions("reading")[0]?.detail).toMatchObject({ status: "failed" });
	});

	it("a question with no answer by its deadline ends with the expired text", async () => {
		h = await harness([{ sure: false, parts: [], alternatives: [{ label: "a", parts: [part("food", "x")] }, { label: "b", parts: [part("feedback", "x")] }] }]);
		await h.workflows.take(h.message(16, "maybe"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		await h.advance(CONFIG.intake.answerMinutes * 60_000 + 1_000);
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: CONFIG.intake.expiredText, replyTo: 16 });
	});

	it("a message with no text is said so, and starts no reading", async () => {
		h = await harness([]);
		await h.workflows.take(h.message(17, undefined));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.intake.unreadableText, replyTo: 17 });
		expect(h.decisions("binding")).toEqual([]);
	});

	it("a reply to a message that became several tasks is said to be ambiguous, and no task is started", async () => {
		h = await harness([]);
		const at = new Date(START).toISOString();
		createTask(h.db, { id: "901", plan: {}, at });
		createTask(h.db, { id: "902", plan: {}, at });
		recordMessage(h.db, { chatId: 1, messageId: 20, task: "901", role: "origin", at });
		recordMessage(h.db, { chatId: 1, messageId: 20, task: "902", role: "origin", at });
		await h.workflows.take(h.message(21, "which one?", { replyTo: 20 }));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.intake.ambiguousText, replyTo: 21 });
		expect(h.decisions("binding")[0]?.detail).toMatchObject({ rule: "several" });
	});

	it("a reply to one task's message is bound to that task, and the binding is logged", async () => {
		h = await harness([{ sure: true, parts: [part("food", "a toast")], alternatives: [] }]);
		createTask(h.db, { id: "903", plan: {}, at: new Date(START).toISOString() });
		recordMessage(h.db, { chatId: 1, messageId: 30, task: "903", role: "origin", at: new Date(START).toISOString() });
		await h.workflows.take(h.message(31, "and a toast", { replyTo: 30 }));
		await waitFor(() => h.sent.length === 1);
		expect(h.decisions("binding")[0]).toMatchObject({ task: "903", detail: { rule: "reply" } });
	});

	it("a plain message while one question waits is the answer to it, and the reply says it was delivered", async () => {
		h = await harness([
			{ sure: false, parts: [], alternatives: [{ label: "a", parts: [part("food", "x")] }, { label: "b", parts: [part("feedback", "x")] }] },
			{ sure: true, parts: [part("food", "2 eggs")], alternatives: [] },
		]);
		await h.workflows.take(h.message(40, "2 eggs maybe"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		await h.workflows.take(h.message(41, "I mean the eggs"));
		await waitFor(() => h.sent.length === 3);
		expect(h.decisions("binding").map((item) => item.detail.rule)).toEqual(["read", "answer"]);
		expect(h.sent.map((item) => item.text)).toContain(CONFIG.telegram.noteText);
	});

	it("a command starts a reading, and the binding records the command", async () => {
		h = await harness([{ sure: true, parts: [part("weight", "70 kg", { value: 70, unit: "kg", fromDraft: true })], alternatives: [] }]);
		await h.workflows.take(h.message(50, "/weight 70 kg", { command: "weight" }));
		await waitFor(() => h.sent.length === 1);
		expect(h.decisions("binding")[0]?.detail).toMatchObject({ rule: "command" });
	});

	it("the sweep sends each unsent question once, as a reply to the message it came from", async () => {
		h = await harness([{ sure: false, parts: [], alternatives: [{ label: "a", parts: [part("food", "x")] }, { label: "b", parts: [part("feedback", "x")] }] }]);
		await h.workflows.take(h.message(60, "maybe"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		expect(await h.sweep()).toBe(1);
		expect(await h.sweep()).toBe(0);
		expect(h.sent).toHaveLength(1);
		expect(h.sent[0]?.replyTo).toBe(60);
	});
});

describe("the workflow entry points", () => {
	it("the reading and the part are the kinds, and building them makes no model call", () => {
		const scratch = testDatabase();
		const runtime = (): Runtime => {
			throw new Error("not used");
		};
		const built = workflowsOf({ db: scratch.db, log: fakeLog(), now: () => new Date(START), ports: {}, runtime }, () => {
			throw new Error("no model call while building");
		});
		expect(built.kinds.map((kind) => kind.name)).toEqual(["reading", "part"]);
		scratch.remove();
	});

	it("with no workflows the host has no kinds, and a message is taken and dropped", async () => {
		expect(noWorkflows().kinds).toEqual([]);
		await expect(noWorkflows().take({ chatId: 1, messageId: 2, text: "hi", command: undefined, replyTo: undefined })).resolves.toBeUndefined();
	});
});
