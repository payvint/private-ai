/**
 * The workflow list (src/workflows/index.ts): a workflow declares its plans, ops, commands, parts and amendments in its own folder,
 * and the shared files read the list. A fake workflow added as one more entry is registered, started by its command and its part,
 * and amended by a reply; a list that two workflows contradict fails when it is built.
 */
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import type { Op } from "../../../src/core/ops.ts";
import type { Plan } from "../../../src/core/plan.ts";
import type { Message } from "../../../src/workflows/core/deps.ts";
import { type WorkflowHost, workflowsOf } from "../../../src/workflows/core/index.ts";
import type { WorkflowModule } from "../../../src/workflows/core/module.ts";
import { WORKFLOWS } from "../../../src/workflows/index.ts";
import { fakeLog, testDatabase } from "../../channels/telegram/fakes.ts";
import { byShape, harness, type Harness, part, waitFor } from "../harness.ts";

/** A note's input: the message, and the words to say back. */
interface NoteInput extends Message {
	text: string;
	sentAt: string;
}

const NOTE_PLAN: Plan = {
	goal: "Say your note back.",
	inputLabels: { chatId: "public", messageId: "public", text: "private", sentAt: "public" },
	steps: [{ id: "say", where: "mac", op: "note.say", inputs: { text: "input.text" } }],
};

/** The note's one op: it says the words back, as a reply to the message, and marks it done. */
const noteSay: Op = {
	name: "note.say",
	label: "saying your note",
	where: "mac",
	inputs: { text: "private" },
	outputs: {},
	effects: ["reply", "react"],
	run: async (context, inputs) => {
		const { chatId, messageId } = context.input as NoteInput;
		await context.effects.reply({ chatId, messageId }, `note: ${String(inputs.text)}`);
		await context.effects.react({ chatId, messageId }, CONFIG.telegram.reactions.success);
		return {};
	},
};

/** A note's input, for a message: the words to say back, and when the message was sent. */
const note = (message: Message, text: string, sentAt: string): NoteInput => ({ chatId: message.chatId, messageId: message.messageId, text, sentAt });

/** A workflow none of the real ones knows: `/note`, the router's "training plan" parts, and any question that is not a trend. */
const NOTE: WorkflowModule = {
	plans: [{ name: "note", version: 1, plan: NOTE_PLAN }],
	ops: () => [noteSay],
	commands: { note: (message, text) => ({ kind: "note@1", input: note(message, text.replace(/^\s*\/note\b/iu, "").trim(), message.sentAt) }) },
	parts: {
		"training plan": ({ input, part: given, now }) => ({ kind: "note@1", input: note(input, given.text, input.sentAt ?? now().toISOString()) }),
		"question or request": ({ input, part: given, comment, now }) => ({ kind: "note@1", input: note(input, comment ?? given.text, input.sentAt ?? now().toISOString()) }),
	},
	amends: { "note@1": "note@1" },
};

/** A router answer that is sure, with its parts as [workflow, words] pairs. */
const sure = (...parts: Array<[string, string]>) => ({ sure: true, parts: parts.map(([kind, text]) => part(kind, text)), alternatives: [] });

/** The kind and input of every task the runtime was asked to start, by its label. */
function startsOf(start: { mock: { calls: unknown[][] } }): Array<{ kind: string; input: unknown }> {
	return start.mock.calls.map((call) => {
		const kind = call[0] as { name: string; version: number };
		return { kind: `${kind.name}@${kind.version}`, input: call[1] };
	});
}

describe("a new workflow is one more entry in the list", () => {
	let h: Harness;

	afterEach(async () => {
		await h?.close();
	});

	it("its plan is a kind after the other plans and before the retired ones, and its live task is stepped by its plan", async () => {
		h = await harness([], undefined, { modules: [...WORKFLOWS, NOTE] });
		const labels = h.workflows.kinds.map((kind) => `${kind.name}@${kind.version}`);
		expect(labels).toEqual(["reading@1", "trend@2", "weight@1", "weight@2", "food@1", "training@1", "goal@1", "fields@1", "note@1", "weight-amend@1"]);
		expect(h.workflows.stepOf?.({ kind: "note@1", step: "say" } as never)).toEqual({ n: 1, total: 1, label: "saying your note" });
	});

	it("its command starts its plan with the input it builds, linked to the message as its origin, and the plan replies", async () => {
		h = await harness([], undefined, { modules: [...WORKFLOWS, NOTE] });
		const start = vi.spyOn(h.runtime(), "start");
		await h.workflows.take(h.message(10, "/note buy milk", { command: "note" }));
		await waitFor(() => h.sent.length === 1);
		expect(startsOf(start)).toEqual([{ kind: "note@1", input: { chatId: 1, messageId: 10, text: "buy milk", sentAt: h.message(10, "").sentAt } }]);
		expect(h.sent[0]).toMatchObject({ text: "note: buy milk", replyTo: 10 });
		expect(h.reactions.map((reaction) => reaction.emoji)).toEqual([CONFIG.telegram.reactions.reading, CONFIG.telegram.reactions.success]);
		expect(h.db.prepare("SELECT role, kind FROM task_messages WHERE message_id = 10").all()).toEqual([{ role: "origin", kind: "note@1" }]);
	});

	it("without it in the list, its command is read as a message with its name", async () => {
		h = await harness([]);
		const start = vi.spyOn(h.runtime(), "start");
		await h.workflows.take(h.message(10, "/note buy milk", { command: "note" }));
		await waitFor(() => start.mock.calls.length === 1);
		expect(startsOf(start)).toMatchObject([{ kind: "reading@1", input: { bound: { rule: "command", command: "note" } } }]);
	});

	it("a part the router gives it starts its plan with the part's words, linked to the message", async () => {
		h = await harness([sure(["training plan", "plan my week"])], undefined, { modules: [...WORKFLOWS, NOTE] });
		const start = vi.spyOn(h.runtime(), "start");
		await h.workflows.take(h.message(11, "plan my week"));
		await waitFor(() => h.sent.length === 1);
		expect(startsOf(start)[1]).toEqual({ kind: "note@1", input: { chatId: 1, messageId: 11, text: "plan my week", sentAt: h.message(11, "").sentAt } });
		expect(h.sent.map((sent) => sent.text)).toEqual(["note: plan my week"]);
		expect(h.db.prepare("SELECT role, kind FROM task_messages WHERE message_id = 11 ORDER BY kind").all()).toEqual([
			{ role: "origin", kind: "note@1" },
			{ role: "ask", kind: "reading@1" },
		]);
	});

	it("two workflows that take one part run in list order: the trend takes its question first, and the note takes any other", async () => {
		h = await harness(byShape([sure(["question or request", "how's my weight going?"]), sure(["question or request", "remind me to stretch"])], []), undefined, {
			modules: [...WORKFLOWS, NOTE],
		});
		const start = vi.spyOn(h.runtime(), "start");
		await h.workflows.take(h.message(12, "how's my weight going?"));
		await waitFor(() => h.sent.length === 1);
		await h.workflows.take(h.message(13, "remind me to stretch"));
		await waitFor(() => h.sent.length === 2);
		expect(startsOf(start).map((started) => started.kind)).toEqual(["reading@1", "trend@2", "reading@1", "note@1"]);
		expect(h.sent[1]?.text).toBe("note: remind me to stretch");
	});

	it("a reply to its task starts the kind its amends name, with the reply as its origin", async () => {
		h = await harness([], undefined, { modules: [...WORKFLOWS, NOTE] });
		await h.workflows.take(h.message(10, "/note buy milk", { command: "note" }));
		await waitFor(() => h.sent.length === 1);
		const start = vi.spyOn(h.runtime(), "start");
		await h.workflows.take(h.message(11, "and eggs", { replyTo: 1001 }));
		await waitFor(() => h.sent.length === 2);
		expect(startsOf(start)).toMatchObject([{ kind: "note@1", input: { chatId: 1, messageId: 11, text: "and eggs", rule: "reply", replyTo: 1001 } }]);
		expect(h.sent[1]).toMatchObject({ text: "note: and eggs", replyTo: 11 });
	});
});

describe("a list that two workflows contradict fails when it is built", () => {
	const scratch = testDatabase();
	const host: WorkflowHost = { db: scratch.db, log: fakeLog(), now: () => new Date(0), ports: {}, runtime: () => { throw new Error("no runtime"); } };
	const noGateway = () => {
		throw new Error("no gateway");
	};
	const build = (modules: readonly WorkflowModule[]) => () => workflowsOf(host, noGateway, modules);
	const noOps = (module: Omit<WorkflowModule, "ops">): WorkflowModule => ({ ops: () => [], ...module });

	afterAll(() => {
		scratch.remove();
	});

	it("the real list builds, and so does one with the note added", () => {
		expect(build(WORKFLOWS)).not.toThrow();
		expect(build([...WORKFLOWS, NOTE])).not.toThrow();
	});

	it("two plans with one label", () => {
		expect(build([...WORKFLOWS, noOps({ plans: [{ name: "food", version: 1, plan: NOTE_PLAN }] })])).toThrow("two kinds have the label food@1");
		expect(build([NOTE, noOps({ plans: NOTE.plans })])).toThrow("two kinds have the label note@1");
	});

	it("a plan with the reading's label, or a retired kind with a plan's", () => {
		expect(build([NOTE, noOps({ plans: [{ name: "reading", version: 1, plan: NOTE_PLAN }] })])).toThrow("two kinds have the label reading@1");
		expect(build([...WORKFLOWS, noOps({ plans: [], retired: [{ name: "food", version: 1, first: "end", phases: {} }] })])).toThrow("two kinds have the label food@1");
	});

	it("two workflows with one command", () => {
		expect(build([...WORKFLOWS, { ...NOTE, commands: { food: NOTE.commands?.note as never } }])).toThrow("two workflows have the command food");
	});

	it("an amendment to a label no workflow has", () => {
		expect(build([...WORKFLOWS, { ...NOTE, amends: { "note@1": "note@2" } }])).toThrow("the amendment of note@1 is note@2, which no workflow has");
	});

	it("a workflow that takes the router's answer or feedback parts, which the reading keeps", () => {
		const takes = NOTE.parts?.["training plan"] as never;
		expect(build([...WORKFLOWS, { ...NOTE, parts: { answer: takes } }])).toThrow("a workflow takes the router's answer parts, which the reading keeps");
		expect(build([...WORKFLOWS, { ...NOTE, parts: { feedback: takes } }])).toThrow("a workflow takes the router's feedback parts, which the reading keeps");
	});

	it("two ops with one name", () => {
		expect(build([...WORKFLOWS, { ...NOTE, ops: () => [noteSay, { ...noteSay }] }])).toThrow("two ops are named note.say");
		expect(build([...WORKFLOWS, { ...NOTE, ops: () => [noteSay, { ...noteSay, name: "food.reply" }] }])).toThrow("two ops are named food.reply");
	});

	it("a task of a kind no workflow has fails when it is asked for, and the message is not marked", async () => {
		const reactions: unknown[] = [];
		const lost: WorkflowModule = { ...NOTE, commands: { note: (message) => ({ kind: "lost@1", input: message }) } };
		const react = async (...args: unknown[]) => {
			reactions.push(args);
		};
		const workflows = workflowsOf({ ...host, ports: { react } }, noGateway, [lost]);
		const message = { chatId: 1, messageId: 10, text: "/note x", command: "note", replyTo: undefined, sentAt: "2026-12-15T08:00:00.000Z" };
		await expect(workflows.take(message)).rejects.toThrow("no workflow has the kind lost@1");
		expect(reactions).toEqual([]);
	});
});
