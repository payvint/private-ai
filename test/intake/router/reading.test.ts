import { afterEach, describe, expect, it, vi } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import type { LocalChat } from "../../../src/models/ollama.ts";
import { waitFor } from "../../channels/telegram/fakes.ts";
import { actions, byShape, harness, type Harness, part, routeCalls, START } from "../../workflows/harness.ts";
import { createTask } from "../../../src/store/tasks.ts";
import { recordMessage } from "../../../src/store/origins.ts";

const MINUTE = 60_000;

/** The input the weight reader was started with: the start call whose kind is the reader (named "weight"). */
const readerInput = (start: { mock: { calls: unknown[][] } }) => start.mock.calls.find((call) => (call[0] as { name: string }).name === "weight")?.[1];

/** A router answer that is sure, with its parts as [workflow, words] pairs. */
const sure = (...parts: Array<[string, string]>) => ({ sure: true, parts: parts.map(([kind, text]) => part(kind, text)), alternatives: [] });

describe("the reading workflow: the router splits a message, and each part goes where it belongs", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	it("a weight part is logged by a weight reader, and the reader replies to the message", async () => {
		h = await harness([sure(["weight", "70.2 kg today"]), actions({ action: "log", value: 70.2, unit: "kg", quote: "70.2 kg today" })]);
		await h.workflows.take(h.message(10, "70.2 kg today"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ chatId: 1, text: "Got it: 70.2 kg today", replyTo: 10 });
		await waitFor(() => h.reactions.length === 2);
		expect(h.decisions("reading")[0]?.detail).toMatchObject({ status: "split" });
		expect(h.decisions("overrule")).toEqual([]);
	});

	it("2 eggs and toast routed as food starts a food task with its words, and the router says nothing", async () => {
		h = await harness([sure(["food", "2 eggs and toast"])]);
		const start = vi.spyOn(h.runtime(), "start");
		await h.workflows.take(h.message(11, "2 eggs and toast"));
		await waitFor(() => start.mock.calls.some((call) => (call[0] as { name: string }).name === "food"));
		const food = start.mock.calls.find((call) => (call[0] as { name: string }).name === "food");
		expect(food?.[1]).toMatchObject({ text: "2 eggs and toast", message: "2 eggs and toast", chatId: 1, messageId: 11, rule: "read" });
		expect(h.sent.some((sent) => sent.text.includes("not supported"))).toBe(false);
	});

	it("I had oats for breakfast and weighed 75 kg: food and weight each start their own task", async () => {
		h = await harness(byShape([sure(["food", "I had oats for breakfast"], ["weight", "weighed 75 kg"])], [actions({ action: "log", value: 75, unit: "kg", quote: "weighed 75 kg" })]));
		const start = vi.spyOn(h.runtime(), "start");
		await h.workflows.take(h.message(12, "I had oats for breakfast and weighed 75 kg"));
		await waitFor(() => start.mock.calls.filter((call) => ["food", "weight"].includes((call[0] as { name: string }).name)).length === 2);
		const names = start.mock.calls.map((call) => (call[0] as { name: string }).name);
		expect(names).toEqual(expect.arrayContaining(["food", "weight"]));
		expect(start.mock.calls.find((call) => (call[0] as { name: string }).name === "food")?.[1]).toMatchObject({ text: "I had oats for breakfast" });
	});

	it("bench press 120 kg, I weigh 80 kg: the weight reader stores 80, and the training reader logs the lift", async () => {
		h = await harness(
			byShape(
				[sure(["training", "bench press 120 kg"], ["weight", "I weigh 80 kg"])],
				[actions({ action: "log", exercise: "bench press", kg: 120, quote: "bench press 120 kg" }), actions({ action: "log", value: 80, unit: "kg", quote: "I weigh 80 kg" })],
			),
		);
		const start = vi.spyOn(h.runtime(), "start");
		await h.workflows.take(h.message(30, "bench press 120 kg, I weigh 80 kg"));
		await waitFor(() => h.sent.length === 2);
		const texts = h.sent.map((sent) => sent.text).sort();
		expect(texts).toEqual(["Got it: 80.0 kg today", "Logged: bench press at 120 kg."].sort());
		expect(readerInput(start)).toMatchObject({ text: "I weigh 80 kg", message: "bench press 120 kg, I weigh 80 kg" });
		expect(h.db.prepare("SELECT kg FROM weights").all().map((row) => Number(row.kg))).toEqual([80]);
	});

	it("a question about how the weight is going starts the trend answer, and nothing is logged", async () => {
		h = await harness(byShape([sure(["question or request", "how's my weight going?"])], []));
		await h.workflows.take(h.message(12, "how's my weight going?"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]?.text).toMatch(/^Here is your trend\./);
		expect(h.sent[0]?.replyTo).toBe(12);
		expect(h.db.prepare("SELECT count(*) AS n FROM weights").get()?.n).toBe(0);
	});

	it("a question that is not about the weight is said it cannot be answered yet, and nothing is started", async () => {
		const text = "is it possible to buy tuna with 90 kg of weight for my birthday";
		h = await harness([sure(["question or request", text])]);
		await h.workflows.take(h.message(13, text));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.intake.questionText, replyTo: 13 });
		expect(h.db.prepare("SELECT count(*) AS n FROM weights").get()?.n).toBe(0);
	});

	it("no 72, sent 3 minutes after 70.2 kg and not as a reply, goes to the router, which sees the history, and changes the weight", async () => {
		const seen: LocalChat[] = [];
		h = await harness(byShape([sure(["weight", "70.2 kg today"]), sure(["weight", "no 72"])], [actions({ action: "log", value: 70.2, unit: "kg", quote: "70.2 kg today" }), actions({ action: "change", record: 1, value: 72, quote: "no 72" })], seen));
		await h.workflows.take(h.message(10, "70.2 kg today"));
		await waitFor(() => h.sent.length === 1);
		await h.advance(3 * MINUTE);
		await h.workflows.take(h.message(21, "no 72"));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Changed: 72.0 kg today", replyTo: 21 });
		const second = routeCalls(seen)[1];
		expect(JSON.stringify(second)).toContain("70.2 kg today");
		expect(h.db.prepare("SELECT kg FROM weights WHERE superseded_by IS NULL").all().map((row) => Number(row.kg))).toEqual([72]);
	});

	it("a typed no while a question is open is routed as an answer, and answers the question", async () => {
		h = await harness([
			{
				sure: false,
				parts: [],
				alternatives: [
					{ label: "log the meal", parts: [part("food", "2 eggs and toast")] },
					{ label: "only answer", parts: [part("question or request", "is that enough protein?")] },
				],
			},
			sure(["answer", "no"]),
			sure(["feedback", "no"]),
		]);
		await h.workflows.take(h.message(12, "2 eggs and toast, is that enough protein?"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		await h.workflows.take(h.message(21, "no"));
		await waitFor(() => h.sent.length === 3);
		expect(h.sent[1]).toMatchObject({ text: CONFIG.telegram.noteText, replyTo: 21 });
		expect(h.db.prepare("SELECT count(*) AS n FROM questions WHERE answered_at IS NULL").get()?.n).toBe(0);
	});

	it("an unsure router asks with its two splits as buttons, and a button picks its split", async () => {
		h = await harness([
			{
				sure: false,
				parts: [],
				alternatives: [
					{ label: "log the meal", parts: [part("food", "2 eggs and toast")] },
					{ label: "only answer", parts: [part("question or request", "is that enough protein?")] },
				],
			},
		]);
		await h.workflows.take(h.message(14, "2 eggs and toast, is that enough protein?"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		expect(await h.sweep()).toBe(1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.intake.unsureText, replyTo: 14 });
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("log the meal");
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("only answer");
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("Comment");
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		await h.runtime().answer(Number(question?.task_id), Number(question?.id), "only answer");
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: CONFIG.intake.questionText, replyTo: 14 });
	});

	it("a typed comment on the router's question is routed with the original message, and the reader sees both", async () => {
		h = await harness([
			{
				sure: false,
				parts: [],
				alternatives: [
					{ label: "a body weight", parts: [part("weight", "80 kg")] },
					{ label: "a lift", parts: [part("training", "80 kg")] },
				],
			},
			sure(["weight", "80 kg"]),
			actions({ action: "log", value: 80, unit: "kg", quote: "80 kg" }),
		]);
		await h.workflows.take(h.message(15, "80 kg"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		await h.runtime().answer(Number(question?.task_id), Number(question?.id), "it is what I weigh this morning");
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM weights").get()?.n === 1);
		expect(h.db.prepare("SELECT kg FROM weights").all().map((row) => Number(row.kg))).toEqual([80]);
	});

	it("a part whose words are not in the message gives the weight reader the whole message", async () => {
		h = await harness([sure(["weight", "seventy kilos"]), actions({ action: "log", value: 70.2, unit: "kg", quote: "70.2 kg" })]);
		const start = vi.spyOn(h.runtime(), "start");
		await h.workflows.take(h.message(15, "I weigh 70.2 kg"));
		await waitFor(() => h.sent.length === 1);
		expect(readerInput(start)).toMatchObject({ text: "I weigh 70.2 kg", message: "I weigh 70.2 kg" });
	});

	it("an answer with no open question fails the message, and the router's no answer fails it too", async () => {
		h = await harness([sure(["answer", "no"]), {}]);
		await h.workflows.take(h.message(16, "no"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.intake.readFailedText, replyTo: 16 });
		await h.workflows.take(h.message(17, "what?"));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: CONFIG.intake.readFailedText, replyTo: 17 });
	});

	it("a part read as feedback is stored with the last task that had a reply in the chat, and the reply says Noted", async () => {
		h = await harness([sure(["feedback", "the label is wrong"])]);
		createTask(h.db, { id: "30", plan: {}, at: new Date(START).toISOString() });
		recordMessage(h.db, { chatId: 1, messageId: 9, task: "30", role: "reply", at: new Date(START).toISOString() });
		await h.workflows.take(h.message(10, "the label is wrong"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.intake.feedbackNotedText, replyTo: 10 });
		expect(h.db.prepare("SELECT task_id, reply_to, message_id, text FROM feedback").all()).toEqual([
			{ task_id: "30", reply_to: null, message_id: 10, text: "the label is wrong" },
		]);
	});

	it("a training plan part is still said to be not logged", async () => {
		h = await harness([sure(["training plan", "make me a plan"])]);
		await h.workflows.take(h.message(12, "make me a plan"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.intake.unloggedText.replace("{kind}", "training plan"), replyTo: 12 });
		expect(h.db.prepare("SELECT count(*) AS n FROM feedback").get()).toEqual({ n: 0 });
	});
});
