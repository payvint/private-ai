import { afterEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import { checkPlan } from "../../../src/core/plan.ts";
import { catalogOf } from "../../../src/workflows/core/catalog.ts";
import { currentOf, HINTS_HEADER, weightReaderOps } from "../../../src/workflows/weight/reader.ts";
import { weightReaderPlan } from "../../../src/workflows/weight/workflow.ts";
import { createTask } from "../../../src/store/tasks.ts";
import { recordWeight, supersedeRow, weightsSince } from "../../../src/store/weights.ts";
import type { WorkflowDeps } from "../../../src/workflows/core/deps.ts";
import type { OpContext } from "../../../src/core/ops.ts";
import { fakeLog, testDatabase, waitFor } from "../../channels/telegram/fakes.ts";
import { actions, harness, type Harness, part, START } from "../harness.ts";
import { fill } from "../../../src/workflows/core/text.ts";

const MINUTE = 60_000;

/** A weight row as the database holds it: its kilograms, the task that stored it, and the task that replaced it. */
interface Row {
	kg: number;
	task: string;
	by: string | null;
	at: string;
}

const READING = { sure: true, parts: [part("weight", "70.2 kg")], alternatives: [] };
/** The reader logs the first weight, so every script has this action right after the router's answer. */
/** The router's answer for one message: one part, of its workflow, with its words. */
const route = (kind: string, text: string) => ({ sure: true, parts: [part(kind, text)], alternatives: [] });
const LOG = actions({ action: "log", value: 70.2, unit: "kg", quote: "70.2 kg" });
/** A reading of a message that is not about a weight: the reader's reply, when the reading runs. */
const NOTE = (words: string) => ({ sure: true, parts: [part("feedback", words)], alternatives: [] });

/** The message id the bot's first reply with this prefix got: the fake chat numbers its sends from 1001. */
function idOf(h: Harness, prefix: string): number {
	const index = h.sent.findIndex((sent) => sent.text.startsWith(prefix));
	if (index < 0) throw new Error(`no reply starts with ${prefix}`);
	return 1001 + index;
}

/** Sends the reader's open question to the chat with its buttons, as the sweep does. */
async function sendQuestion(h: Harness): Promise<void> {
	await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions WHERE answered_at IS NULL").get()?.n === 1);
	await h.sweep();
}

/** Answers the open question, as the chat does: a button's words, or what you typed. */
async function answerWith(h: Harness, text: string): Promise<void> {
	const question = h.db.prepare("SELECT id, task_id FROM questions WHERE answered_at IS NULL ORDER BY id DESC LIMIT 1").get();
	await h.runtime().answer(Number(question?.task_id), Number(question?.id), text);
}

/** Logs 70.2 kg from a message of today, and waits for its reply. */
async function logWeightOf(h: Harness): Promise<void> {
	await h.workflows.take(h.message(10, "70.2 kg today"));
	await waitFor(() => h.sent.length === 1);
}

describe("a message about your weight is read by the weight reader", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	function rows(): Row[] {
		return h.db
			.prepare("SELECT kg, task_id, superseded_by, measured_at FROM weights ORDER BY id")
			.all()
			.map((row) => ({ kg: Number(row.kg), task: String(row.task_id), by: row.superseded_by === null ? null : String(row.superseded_by), at: String(row.measured_at) }));
	}

	const current = () => weightsSince(h.db, "2026-01-01T00:00:00.000Z").map((row) => row.kg);

	/** Logs 70.2 kg, and waits for its reply. */
	async function logWeight(): Promise<void> {
		await h.workflows.take(h.message(10, "70.2 kg today"));
		await waitFor(() => h.sent.length === 1);
	}

	it("no 72, not a reply, changes the weight: the old row is superseded, the new row keeps its time, and the trend has 72 only", async () => {
		h = await harness([READING, LOG, route("weight", "no 72"), actions({ action: "change", record: 1, value: 72, quote: "no 72" }), { reply: "Here is your trend." }]);
		await logWeight();
		await h.workflows.take(h.message(11, "no 72"));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Changed: 72.0 kg today", replyTo: 11 });
		const [old, fresh] = rows();
		expect(old).toMatchObject({ kg: 70.2, by: fresh?.task });
		expect(fresh).toMatchObject({ kg: 72, by: null, at: old?.at });
		expect(current()).toEqual([72]);
	});

	it("a reply that the weight was not yours removes it: the row is superseded and no row is added", async () => {
		h = await harness([READING, LOG, actions({ action: "remove", record: 1, quote: "that wasn't my weight" })]);
		await logWeight();
		await h.workflows.take(h.message(11, "that wasn't my weight", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Removed 70.2 kg of today.", replyTo: 11 });
		expect(rows()).toMatchObject([{ kg: 70.2, by: expect.any(String) as unknown as string }]);
		expect(rows()).toHaveLength(1);
		expect(current()).toEqual([]);
	});

	it("after a removal, my weight is 80 kg is stored as a new weight, with no reference to the removal", async () => {
		h = await harness([READING, LOG, actions({ action: "remove", record: 1, quote: "that wasn't my weight" }), route("weight", "my weight is 80 kg"), actions({ action: "log", value: 80, unit: "kg", quote: "my weight is 80 kg" })]);
		await logWeight();
		await h.workflows.take(h.message(11, "that wasn't my weight", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		await h.workflows.take(h.message(12, "my weight is 80 kg"));
		await waitFor(() => h.sent.length === 3);
		expect(h.sent[2]).toMatchObject({ text: "Got it: 80.0 kg today" });
		expect(h.sent.some((sent) => sent.text.includes("removed already"))).toBe(false);
		expect(current()).toEqual([80]);
	});

	it("a reply to a weight removed already, with a new value, logs it as a new weight", async () => {
		h = await harness([READING, LOG, actions({ action: "remove", record: 1, quote: "that wasn't my weight" }), actions({ action: "log", value: 80, unit: "kg", quote: "80 kg" })]);
		await logWeight();
		await h.workflows.take(h.message(11, "that wasn't my weight", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		await h.workflows.take(h.message(12, "80 kg", { replyTo: idOf(h, "Removed 70.2") }));
		await waitFor(() => h.sent.length === 3);
		expect(h.sent[2]).toMatchObject({ text: "Got it: 80.0 kg today", replyTo: 12 });
		expect(current()).toEqual([80]);
	});

	it("/weight with a body weight in a sentence stores the weight, and a 120 kg lift is asked about, not stored", async () => {
		h = await harness([actions({ action: "log", value: 80, unit: "kg", quote: "80 kg" })]);
		await h.workflows.take(h.message(10, "/weight bench press 120 kg, I weigh 80 kg", { command: "weight" }));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: "Got it: 80.0 kg today" });
		expect(current()).toEqual([80]);
	});

	it("a model that logs the 120 kg lift gets the question with Yes and No, and nothing is stored", async () => {
		h = await harness([actions({ action: "log", value: 120, unit: "kg", quote: "120 kg" })]);
		await h.workflows.take(h.message(10, "/weight bench press 120 kg, I weigh 80 kg", { command: "weight" }));
		await sendQuestion(h);
		expect(h.sent[0]).toMatchObject({ text: "Is 120.0 kg your body weight?" });
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(CONFIG.weight.yesLabel);
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(CONFIG.weight.noLabel);
		expect(current()).toEqual([]);
	});

	it("after the reader asks about 120 kg, Yes logs it", async () => {
		h = await harness([actions({ action: "log", value: 120, unit: "kg", quote: "120 kg" })]);
		await h.workflows.take(h.message(10, "/weight bench press 120 kg", { command: "weight" }));
		await sendQuestion(h);
		expect(h.sent[0]).toMatchObject({ text: "Is 120.0 kg your body weight?" });
		await answerWith(h, CONFIG.weight.yesLabel);
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]?.text).toContain("120.0 kg");
		expect(current()).toEqual([120]);
	});

	it("a model that quotes words you did not write stores nothing, and asks nothing about a number you never wrote", async () => {
		h = await harness([actions({ action: "log", value: 70, unit: "kg", quote: "seventy kilos" })]);
		await h.workflows.take(h.message(10, "/weight I am feeling fine today", { command: "weight" }));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.weight.notLoggedText });
		expect(current()).toEqual([]);
	});

	it("a model that logs a value not written in its quote stores nothing, and asks nothing about it", async () => {
		h = await harness([actions({ action: "log", value: 99, unit: "kg", quote: "72 kg" })]);
		await h.workflows.take(h.message(10, "/weight 72 kg", { command: "weight" }));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.weight.notLoggedText });
		expect(current()).toEqual([]);
	});

	it("a model that changes record 7 when three were shown changes nothing, and the message is read as a new one", async () => {
		h = await harness([
			actions({ action: "log", value: 70.2, unit: "kg", quote: "70.2 kg" }),
			actions({ action: "log", value: 71, unit: "kg", quote: "71 kg" }),
			actions({ action: "log", value: 71.5, unit: "kg", quote: "71.5 kg" }),
			route("weight", "no 72"),
			actions({ action: "change", record: 7, value: 72, quote: "no 72" }),
		]);
		await h.workflows.take(h.message(10, "/weight 70.2 kg", { command: "weight" }));
		await waitFor(() => h.sent.length === 1);
		await h.workflows.take(h.message(11, "/weight 71 kg", { command: "weight" }));
		await waitFor(() => h.sent.length === 2);
		await h.workflows.take(h.message(12, "/weight 71.5 kg", { command: "weight" }));
		await waitFor(() => h.sent.length === 3);
		await h.workflows.take(h.message(13, "no 72"));
		await waitFor(() => h.sent.length === 4);
		expect(current()).toEqual([70.2, 71, 71.5]);
		expect(rows().filter((row) => row.by !== null)).toEqual([]);
		expect(h.logEvents).toContainEqual(expect.objectContaining({ code: "weight.none.no_record" }));
	});

	it("no 72 with no unit and no weight yet asks in kg or lb, with those buttons; a button stores it", async () => {
		h = await harness([actions({ action: "none", quote: "no weight here" }), route("weight", "no 72"), actions({ action: "log", value: 72, quote: "no 72" })]);
		await h.workflows.take(h.message(10, "/weight no weight here", { command: "weight" }));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: "I didn't find a body weight to log." });
		await h.workflows.take(h.message(11, "no 72"));
		await sendQuestion(h);
		expect(h.sent[1]).toMatchObject({ text: "Is 72 in kg or lb?", replyTo: 11 });
		expect(JSON.stringify(h.sent[1]?.markup)).toContain("72 kg");
		expect(JSON.stringify(h.sent[1]?.markup)).toContain("72 lb");
		await answerWith(h, "72 lb");
		await waitFor(() => h.sent.length === 3);
		expect(h.sent[2]).toMatchObject({ text: "Got it: 32.7 kg today" });
		expect(current()).toEqual([32.7]);
	});

	it("no 72 within the window, with no unit, changes the weight in kg, nearest the current weight", async () => {
		h = await harness([READING, LOG, route("weight", "no 72"), actions({ action: "change", record: 1, value: 72, quote: "no 72" })]);
		await logWeight();
		await h.workflows.take(h.message(11, "no 72"));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Changed: 72.0 kg today" });
		expect(h.logEvents).toContainEqual(expect.objectContaining({ code: "weight.change" }));
		expect(current()).toEqual([72]);
	});

	it("a message that is not about the weight in the window is read as a new message, and no task is left waiting", async () => {
		h = await harness([READING, LOG, route("training plan", "a note")]);
		await logWeight();
		await h.workflows.take(h.message(11, "a note"));
		await waitFor(() => h.sent.length === 2);
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM tasks WHERE plan LIKE '%reading@1%'").get()?.n === 2);
		expect(h.decisions("binding").at(-1)).toMatchObject({ detail: { rule: "read" } });
		expect(rows()).toMatchObject([{ kg: 70.2, by: null }]);
		expect(h.sent.at(-1)?.text).toBe(CONFIG.intake.unloggedText.replace("{kind}", "training plan"));
	});

	it("a follow-up after a restart still changes the weight, and no task is left waiting", async () => {
		h = await harness([READING, LOG, actions({ action: "change", record: 1, value: 72, quote: "no 72" })]);
		await logWeight();
		await h.reopen();
		await h.workflows.take(h.message(11, "no 72", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Changed: 72.0 kg today" });
		const live = await h.runtime().live();
		expect(live.filter((task) => task.status === "waiting")).toEqual([]);
	});

	it("a reply to a weight that changes nothing is read again as a new message, by the router (ticket 43)", async () => {
		h = await harness([READING, LOG, actions({ action: "none", quote: "a note" }), route("training plan", "a note")]);
		await logWeight();
		await h.workflows.take(h.message(11, "a note", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: CONFIG.intake.unloggedText.replace("{kind}", "training plan"), replyTo: 11 });
		expect(h.db.prepare("SELECT count(*) AS n FROM tasks WHERE plan LIKE '%reading@1%'").get()?.n).toBe(2);
	});

	it("every bound message writes its binding code to the log", async () => {
		h = await harness([READING, LOG, NOTE("a note")]);
		await logWeight();
		expect(h.logEvents).toContainEqual(expect.objectContaining({ level: "info", component: "intake", code: "bound.read" }));
	});
});

describe("the reader asks when it is not sure", () => {
	let h: Harness;

	const current = () => weightsSince(h.db, "2026-01-01T00:00:00.000Z").map((row) => row.kg);

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	it("an unsure log asks with Yes and No and stores nothing; Yes stores it and says Got it", async () => {
		h = await harness([route("weight", "70 kg"), actions({ action: "log", value: 70, unit: "kg", quote: "70 kg", sure: false })]);
		await h.workflows.take(h.message(10, "70 kg"));
		await sendQuestion(h);
		expect(h.sent[0]).toMatchObject({ text: fill(CONFIG.weight.askBodyText, { kg: "70.0" }) });
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(CONFIG.weight.yesLabel);
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(CONFIG.weight.noLabel);
		expect(current()).toEqual([]);
		await answerWith(h, CONFIG.weight.yesLabel);
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Got it: 70.0 kg today" });
		expect(current()).toEqual([70]);
	});

	it("an unsure log answered No stores nothing and says it was not logged", async () => {
		h = await harness([route("weight", "70 kg"), actions({ action: "log", value: 70, unit: "kg", quote: "70 kg", sure: false })]);
		await h.workflows.take(h.message(10, "70 kg"));
		await sendQuestion(h);
		await answerWith(h, CONFIG.weight.noLabel);
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: CONFIG.weight.notLoggedText });
		expect(current()).toEqual([]);
	});

	it("two sure logs in one message store nothing and ask which weight; the button 72.0 kg stores 72", async () => {
		h = await harness([route("weight", "70 kg, then 72 kg"), actions({ action: "log", value: 70, unit: "kg", quote: "70 kg" }, { action: "log", value: 72, unit: "kg", quote: "72 kg" })]);
		await h.workflows.take(h.message(10, "70 kg, then 72 kg"));
		await sendQuestion(h);
		expect(h.sent[0]).toMatchObject({ text: fill(CONFIG.weight.askWhichText, { options: "70.0 kg or 72.0 kg" }) });
		for (const label of ["70.0 kg", "72.0 kg", CONFIG.weight.neitherLabel]) expect(JSON.stringify(h.sent[0]?.markup)).toContain(label);
		expect(current()).toEqual([]);
		await answerWith(h, "72.0 kg");
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Got it: 72.0 kg today" });
		expect(current()).toEqual([72]);
	});

	it("a typed 72 answers the which question and stores 72", async () => {
		h = await harness([route("weight", "70 kg, then 72 kg"), actions({ action: "log", value: 70, unit: "kg", quote: "70 kg" }, { action: "log", value: 72, unit: "kg", quote: "72 kg" })]);
		await h.workflows.take(h.message(10, "70 kg, then 72 kg"));
		await sendQuestion(h);
		await answerWith(h, "72");
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Got it: 72.0 kg today" });
		expect(current()).toEqual([72]);
	});

	it("a which question answered with a comment starts a new reader task, which reads 72 from the words and stores it", async () => {
		h = await harness([route("weight", "70 kg, then 72 kg"), actions({ action: "log", value: 70, unit: "kg", quote: "70 kg" }, { action: "log", value: 72, unit: "kg", quote: "72 kg" }), actions({ action: "log", value: 72, unit: "kg", quote: "72 kg" })]);
		await h.workflows.take(h.message(10, "70 kg, then 72 kg"));
		await sendQuestion(h);
		await answerWith(h, "the second one");
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Got it: 72.0 kg today" });
		expect(h.logEvents).toContainEqual(expect.objectContaining({ code: "weight.answer.comment" }));
		expect(current()).toEqual([72]);
	});

	it("a Yes or No question answered with a comment the model reads as none stores nothing and says it was not logged", async () => {
		h = await harness([route("weight", "70 kg"), actions({ action: "log", value: 70, unit: "kg", quote: "70 kg", sure: false }), actions({ action: "none", quote: "70 kg" })]);
		await h.workflows.take(h.message(10, "70 kg"));
		await sendQuestion(h);
		await answerWith(h, "maybe, I was sick that day");
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: CONFIG.weight.notLoggedText });
		expect(current()).toEqual([]);
	});

	it("a comment whose re-read is unsure again replies that it is still unsure, asks nothing more, and stores nothing", async () => {
		h = await harness([route("weight", "70 kg, then 72 kg"), actions({ action: "log", value: 70, unit: "kg", quote: "70 kg" }, { action: "log", value: 72, unit: "kg", quote: "72 kg" }), actions({ action: "log", value: 72, unit: "kg", quote: "72 kg", sure: false })]);
		await h.workflows.take(h.message(10, "70 kg, then 72 kg"));
		await sendQuestion(h);
		await answerWith(h, "the second one");
		await waitFor(() => h.sent.length === 2);
		await h.sweep();
		expect(h.sent).toHaveLength(2);
		expect(h.sent[1]).toMatchObject({ text: CONFIG.weight.stillUnsureText });
		expect(h.db.prepare("SELECT count(*) AS n FROM questions WHERE answered_at IS NULL").get()?.n).toBe(0);
		expect(current()).toEqual([]);
	});

	it("the re-read's words end with the comment, and its context holds the question and the comment", async () => {
		h = await harness([route("weight", "70 kg, then 72 kg"), actions({ action: "log", value: 70, unit: "kg", quote: "70 kg" }, { action: "log", value: 72, unit: "kg", quote: "72 kg" }), actions({ action: "log", value: 72, unit: "kg", quote: "72 kg" })]);
		await h.workflows.take(h.message(10, "70 kg, then 72 kg"));
		await sendQuestion(h);
		await answerWith(h, "the second one");
		await waitFor(() => h.sent.length === 2);
		const question = fill(CONFIG.weight.askWhichText, { options: "70.0 kg or 72.0 kg" });
		const rereads = h.calls.filter((call) => call.items.some((item) => item.text.endsWith("\nthe second one")));
		expect(rereads).toHaveLength(1);
		const context = rereads[0]?.items.map((item) => item.text).join("\n") ?? "";
		expect(context).toContain(question);
		expect(context).toContain("the second one");
	});

	it("an unsure change of #1 asks the change; Yes supersedes the row", async () => {
		h = await harness([READING, LOG, route("weight", "no 72"), actions({ action: "change", record: 1, value: 72, quote: "no 72", sure: false })]);
		await logWeightOf(h);
		await h.workflows.take(h.message(11, "no 72"));
		await sendQuestion(h);
		expect(h.sent[1]).toMatchObject({ text: fill(CONFIG.weight.askChangeText, { old: "70.2", day: "today", kg: "72.0" }) });
		expect(current()).toEqual([70.2]);
		expect(h.logEvents).toContainEqual(expect.objectContaining({ code: "weight.ask.model_unsure" }));
		await answerWith(h, CONFIG.weight.yesLabel);
		await waitFor(() => h.sent.length === 3);
		expect(h.sent[2]).toMatchObject({ text: "Changed: 72.0 kg today" });
		expect(current()).toEqual([72]);
	});

	it("no answer in time replies that nothing was logged, and stores nothing", async () => {
		h = await harness([route("weight", "70 kg"), actions({ action: "log", value: 70, unit: "kg", quote: "70 kg", sure: false })]);
		await h.workflows.take(h.message(10, "70 kg"));
		await sendQuestion(h);
		await h.advance((CONFIG.intake.answerMinutes + 1) * MINUTE);
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: CONFIG.intake.expiredText });
		expect(current()).toEqual([]);
	});

	it("a write with a question in the same message writes, and asks nothing", async () => {
		h = await harness([READING, LOG, route("weight", "that wasn't my weight, maybe 72 kg"), actions({ action: "remove", record: 1, quote: "that wasn't my weight" }, { action: "log", value: 72, unit: "kg", quote: "maybe 72 kg", sure: false })]);
		await logWeightOf(h);
		await h.workflows.take(h.message(11, "that wasn't my weight, maybe 72 kg"));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Removed 70.2 kg of today." });
		await h.sweep();
		expect(h.sent.length).toBe(2);
		expect(current()).toEqual([]);
	});
});

describe("superseding a weight in the store", () => {
	const at = "2026-12-15T07:00:00.000Z";
	function setup() {
		const scratch = testDatabase();
		for (const id of ["1", "2", "3", "4"]) createTask(scratch.db, { id, plan: {}, at });
		recordWeight(scratch.db, { task: "1", at, kg: 70.2 });
		return scratch;
	}
	const current = (db: ReturnType<typeof testDatabase>["db"]) => weightsSince(db, at).map((row) => row.kg);

	it("two corrections of the same weight leave one current row: the later one replaces the earlier", () => {
		const scratch = setup();
		expect(supersedeRow(scratch.db, { by: "2", rowTask: "1", replacement: { kg: 72, at } })).toBe(true);
		expect(supersedeRow(scratch.db, { by: "3", rowTask: "1", replacement: { kg: 72.5, at } })).toBe(true);
		expect(current(scratch.db)).toEqual([72.5]);
		scratch.remove();
	});

	it("a change to a chain a removal ended writes nothing", () => {
		const scratch = setup();
		supersedeRow(scratch.db, { by: "2", rowTask: "1" });
		expect(supersedeRow(scratch.db, { by: "3", rowTask: "1", replacement: { kg: 72, at } })).toBe(false);
		expect(current(scratch.db)).toEqual([]);
		expect(scratch.db.prepare("SELECT count(*) AS n FROM weights").get()?.n).toBe(1);
		scratch.remove();
	});
});

describe("the weight reader's plan", () => {
	it("the plan passes the plan check against the catalog", () => {
		const scratch = testDatabase();
		const deps: WorkflowDeps = { db: scratch.db, log: fakeLog(), gateway: () => { throw new Error("no model"); }, now: () => new Date(START), ports: {}, runtime: () => { throw new Error("no runtime"); } };
		expect(checkPlan(weightReaderPlan, catalogOf(deps, () => ({ name: "reading", version: 1, first: "read", phases: {} })))).toEqual([]);
		scratch.remove();
	});
});

describe("the chain of a weight, and the kinds the intake starts", () => {
	it("follows a legacy task's find output to its row, and a task with a find of none has no current weight", () => {
		const scratch = testDatabase();
		const deps: WorkflowDeps = { db: scratch.db, log: fakeLog(), gateway: () => { throw new Error("no model"); }, now: () => new Date(START), ports: {}, runtime: () => { throw new Error("no runtime"); } };
		for (const id of ["1", "2", "3"]) createTask(scratch.db, { id, plan: {}, at: "2026-12-15T07:00:00.000Z" });
		recordWeight(scratch.db, { task: "1", at: "2026-12-15T07:00:00.000Z", kg: 70.2 });
		scratch.db.prepare("INSERT INTO step_results (task_id, step_id, output, at) VALUES (?, ?, ?, ?)").run("2", "find", JSON.stringify({ rowTask: "1" }), "2026-12-15T07:00:00.000Z");
		scratch.db.prepare("INSERT INTO step_results (task_id, step_id, output, at) VALUES (?, ?, ?, ?)").run("3", "find", JSON.stringify({ rowTask: "none" }), "2026-12-15T07:00:00.000Z");
		expect(currentOf(deps, "2")).toEqual({ kg: 70.2, at: "2026-12-15T07:00:00.000Z", rowTask: "1" });
		expect(currentOf(deps, "3")).toBeUndefined();
		scratch.remove();
	});

	it("the workflows start the reader as weight@2, step it by its plan, and keep the retired amendment as a stub that ends", async () => {
		const h = await harness([]);
		const kinds = h.workflows.kinds;
		expect(kinds.map((kind) => `${kind.name}@${kind.version}`)).toEqual(["reading@1", "trend@2", "weight@1", "weight@2", "food@1", "training@1", "goal@1", "fields@1", "weight-amend@1"]);
		expect(h.workflows.stepOf?.({ kind: "weight@2", step: "check" } as never)).toEqual({ n: 3, total: 6, label: "checking your weights" });
		expect(h.workflows.stepOf?.({ kind: "reading@1", step: "read" } as never)).toBeUndefined();
		const retired = kinds.find((kind) => kind.name === "weight-amend");
		await expect(retired?.phases.end?.({ task: 1, input: {} })).resolves.toEqual({ move: "finish", result: "retired" });
		await h.close();
	});
});

describe("a part of a message with two weights is read on its own words", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	it("a part with its own quote logs its weight, when the whole message has a second weight", async () => {
		h = await harness([route("weight", "mine is 73 kg"), actions({ action: "log", value: 73, unit: "kg", quote: "mine is 73 kg" })]);
		await h.workflows.take(h.message(10, "my wife's weight is 51 kg and mine is 73 kg"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]?.text).toBe("Got it: 73.0 kg today");
		expect(weightsSince(h.db, "2026-01-01T00:00:00.000Z").map((row) => row.kg)).toEqual([73]);
	});
});

describe("the reader's context reads the part's words, not the whole message", () => {
	it("a part with one weight gets one hint, even when the whole message has two", async () => {
		const scratch = testDatabase();
		try {
			const deps = { db: scratch.db, now: () => new Date(START), zone: "UTC" } as unknown as WorkflowDeps;
			const context = weightReaderOps(deps, () => "weight@2" as never, () => "weight@2" as never).find((op) => op.name === "weight.context");
			const input = { chatId: 1, messageId: 10, text: "mine is 73 kg", message: "my wife's weight is 51 kg and mine is 73 kg", sentAt: new Date(START).toISOString(), rule: "read" };
			const out = (await context?.run({ task: "t", input, step: "context", effects: {} } as unknown as OpContext, {})) as { facts: { hints: Array<{ kg: number; candidate: boolean }> } };
			expect(out.facts.hints).toEqual([{ kg: 73, candidate: true }]);
		} finally {
			scratch.remove();
		}
	});
});

describe("the reader's context has a hints block only when code drafted a weight", () => {
	async function needsOf(text: string): Promise<string> {
		const scratch = testDatabase();
		try {
			const deps = { db: scratch.db, now: () => new Date(START), zone: "UTC" } as unknown as WorkflowDeps;
			const context = weightReaderOps(deps, () => "weight@2" as never, () => "weight@2" as never).find((op) => op.name === "weight.context");
			const input = { chatId: 1, messageId: 10, text, message: text, sentAt: new Date(START).toISOString(), rule: "read" };
			const out = (await context?.run({ task: "t", input, step: "context", effects: {} } as unknown as OpContext, {})) as { needs: string };
			return out.needs;
		} finally {
			scratch.remove();
		}
	}

	it("a message with no weight drafted, such as no 72, has one block less than one with a weight drafted: no note about weights", async () => {
		// Code used to write a note that it found no weight, which told the model "no 72" held none.
		const blocks = async (text: string) => (await needsOf(text)).split("\n\n").length;
		expect(await blocks("no 72")).toBe((await blocks("70 kg")) - 1);
		expect(await needsOf("no 72")).not.toContain(HINTS_HEADER);
	});

	it("a message with a weight drafted, such as 70 kg, has the hints block", async () => {
		expect(await needsOf("70 kg")).toContain(HINTS_HEADER);
	});
});

describe("weights on past days (ticket 53)", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	it("my weight was 74 kg on Monday and 73 kg on Tuesday, sent on Wednesday, stores each on its own day and names the day in each reply", async () => {
		const DAY = 24 * 60 * MINUTE;
		h = await harness(
			[
				{ sure: true, parts: [part("weight", "74 kg on Monday"), part("weight", "73 kg on Tuesday")], alternatives: [] },
				actions({ action: "log", value: 74, unit: "kg", quote: "74 kg", day: "Monday" }),
				actions({ action: "log", value: 73, unit: "kg", quote: "73 kg", day: "Tuesday" }),
			],
			"UTC",
		);
		h.advance(DAY);
		await h.workflows.take(h.message(10, "my weight was 74 kg on Monday and 73 kg on Tuesday"));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent.map((sent) => sent.text).sort()).toEqual(["Got it: 73.0 kg yesterday", "Got it: 74.0 kg on Monday"]);
		const stored = h.db.prepare("SELECT kg, measured_at FROM weights WHERE superseded_by IS NULL ORDER BY measured_at").all();
		expect(stored.map((row) => [Number(row.kg), String(row.measured_at)])).toEqual([
			[74, "2026-12-14T08:00:00.000Z"],
			[73, "2026-12-15T08:00:00.000Z"],
		]);
	});
});
