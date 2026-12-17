import { afterEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { noWorkflows, workflowsOf } from "../../src/workflows/index.ts";
import type { Runtime } from "../../src/core/runtime/types.ts";
import { createTask } from "../../src/store/tasks.ts";
import { recordMessage } from "../../src/store/origins.ts";
import { fakeLog, testDatabase, waitFor } from "../channels/telegram/fakes.ts";
import { harness, type Harness, part, START } from "./harness.ts";

describe("the reading workflow, run on a real runtime", () => {
	let h: Harness;

	function weightsOf(harness: Harness): number[] {
		return harness.db.prepare("SELECT kg FROM weights ORDER BY id").all().map((row) => Number(row.kg));
	}

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	it("a weight with a clear reading is checked, stored, and replied to in one reply, marked read and then done", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "70.2 kg", { value: 70.2, unit: "kg", fromDraft: true })], alternatives: [] },
			{ verdict: "body" },
		]);
		await h.workflows.take(h.message(10, "70.2 kg today"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ chatId: 1, text: "Got it: 70.2 kg today", replyTo: 10 });
		expect(weightsOf(h)).toEqual([70.2]);
		expect(h.calls).toHaveLength(2);
		await waitFor(() => h.reactions.length === 2);
		expect(h.reactions.map((item) => item.emoji)).toEqual(["👌", "👍"]);
		expect(h.decisions("binding")).toEqual([{ task: null, detail: { rule: "read", chatId: 1, messageId: 10 } }]);
		const manifest = JSON.parse(String(h.db.prepare("SELECT manifest FROM calls").get()?.manifest)) as { moment: string; parts: Array<{ name: string }> };
		expect(manifest.moment).toBe("start");
		expect(manifest.parts.map((part) => part.name)).toEqual(["rules", "tools", "needs", "brief", "goal"]);
		expect(h.decisions("reading")[0]?.detail).toMatchObject({ status: "split" });
		expect(h.decisions("overrule")).toEqual([]);
	});

	it("the tuna case: the model reads a question, the weight in code's draft is kept and asked about, and the overrule is logged", async () => {
		const text = "is it possible to buy tuna with 90 kg of weight for my birthday";
		h = await harness([{ sure: true, parts: [part("question or request", text)], alternatives: [] }, { verdict: "not body" }]);
		await h.workflows.take(h.message(11, text));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("A body weight of 90.0 kg");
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

	it("a button picks its reading, and the parts of that reading get one reply, to the message", async () => {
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
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({
			text: ["Logging food is not supported yet, so nothing was saved.", CONFIG.intake.questionText].join("\n"),
			replyTo: 12,
		});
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
		expect(h.sent[1]).toMatchObject({ text: "Logging food is not supported yet, so nothing was saved.", replyTo: 13 });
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
		h = await harness([
			{ sure: true, parts: [part("weight", "70 kg", { value: 70, unit: "kg", fromDraft: true })], alternatives: [] },
			{ verdict: "body" },
		]);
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

	it("a weight the model says is not a body weight is asked with the other parts, and nothing is stored until you choose", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "90 kg", { value: 90, unit: "kg", fromDraft: true }), part("training", "bench press")], alternatives: [] },
			{ verdict: "not body" },
		]);
		await h.workflows.take(h.message(70, "I did a bench press 90 kg today"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		expect(h.sent).toHaveLength(1);
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("A body weight of 90.0 kg");
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("Not a weight");
		expect(weightsOf(h)).toEqual([]);
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		expect(await h.runtime().answer(Number(question?.task_id), Number(question?.id), "Not a weight")).toBe("delivered");
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Logging training is not supported yet, so nothing was saved.", replyTo: 70 });
		expect(weightsOf(h)).toEqual([]);
	});

	it("a lone weight the check says is not a body weight is asked, and choosing not a weight says so and stores nothing", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "2 kg", { value: 2, unit: "kg", fromDraft: true })], alternatives: [] },
			{ verdict: "not body" },
		]);
		await h.workflows.take(h.message(80, "The parcel weighs 2 kg"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("Not a weight");
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		expect(await h.runtime().answer(Number(question?.task_id), Number(question?.id), "Not a weight")).toBe("delivered");
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: CONFIG.weight.notBodyWeightText, replyTo: 80 });
		expect(weightsOf(h)).toEqual([]);
		await waitFor(() => h.reactions.length === 2);
		expect(h.reactions.map((item) => item.emoji)).toEqual(["👌", "👍"]);
	});

	it("a weight whose check gives no answer is reported as not read, marked as failed, and nothing is stored", async () => {
		h = await harness([{ sure: true, parts: [part("weight", "70.2 kg", { value: 70.2, unit: "kg", fromDraft: true })], alternatives: [] }, "not a check"]);
		await h.workflows.take(h.message(90, "70.2 kg today"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.intake.readFailedText, replyTo: 90 });
		expect(weightsOf(h)).toEqual([]);
		await waitFor(() => h.reactions.length === 2);
		expect(h.reactions.map((item) => item.emoji)).toEqual(["👌", "👎"]);
	});

	it("a weight and food in one message are asked first, and the chosen reading keeps the food in its reply", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "75 kg", { value: 75, unit: "kg", fromDraft: true }), part("food", "oats and banana")], alternatives: [] },
			{ verdict: "body" },
		]);
		await h.workflows.take(h.message(96, "Weight 75 kg. Breakfast: oats and banana."));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		expect(weightsOf(h)).toEqual([]);
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		expect(await h.runtime().answer(Number(question?.task_id), Number(question?.id), "A body weight of 75.0 kg")).toBe("delivered");
		// The question went out first; the weight and the food are the two replies after it, in either order.
		await waitFor(() => h.sent.length === 3);
		expect(h.sent.slice(1).map((sent) => sent.text).sort()).toEqual(
			["Got it: 75.0 kg today", "Logging food is not supported yet, so nothing was saved."].sort(),
		);
		expect(h.sent.slice(1).every((sent) => sent.replyTo === 96)).toBe(true);
		expect(weightsOf(h)).toEqual([75]);
	});

	it("a weight the code rule does not call clear is asked, even when the check says body: the tent case", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "70 kg", { value: 70, unit: "kg", fromDraft: true })], alternatives: [] },
			{ verdict: "body" },
		]);
		await h.workflows.take(h.message(100, "We will go to the trip and tent weight is 70 kg"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("A body weight of 70.0 kg");
		expect(weightsOf(h)).toEqual([]);
	});

	it("a clear weight the check calls not a body weight, or is unsure of, is asked and nothing is stored", async () => {
		const cases = [
			[101, "not body"],
			[102, "unsure"],
		] as const;
		for (const [index, [messageId, verdict]] of cases.entries()) {
			if (index > 0) {
				await h.runtime().close();
				h.db.close();
			}
			h = await harness([{ sure: true, parts: [part("weight", "70.2 kg", { value: 70.2, unit: "kg", fromDraft: true })], alternatives: [] }, { verdict }]);
			await h.workflows.take(h.message(messageId, "70.2 kg today"));
			await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
			await h.sweep();
			expect(JSON.stringify(h.sent[0]?.markup)).toContain("A body weight of 70.2 kg");
			expect(weightsOf(h)).toEqual([]);
		}
	});

	it("the check runs at the check temperature, and the reading keeps the model's default", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "70.2 kg", { value: 70.2, unit: "kg", fromDraft: true })], alternatives: [] },
			{ verdict: "body" },
		]);
		await h.workflows.take(h.message(103, "70.2 kg today"));
		await waitFor(() => h.sent.length === 1);
		expect(h.calls[0]?.temperature).toBeUndefined();
		expect(h.calls[1]?.temperature).toBe(CONFIG.models.local.checkTemperature);
	});

	it("a question the model reads as nothing to log is answered with the can't-answer text, and nothing is logged", async () => {
		h = await harness([{ sure: true, parts: [], alternatives: [] }]);
		await h.workflows.take(h.message(116, "What is my wife's weight?"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.intake.questionText, replyTo: 116 });
		expect(weightsOf(h)).toEqual([]);
		await waitFor(() => h.reactions.length === 2);
		expect(h.reactions.map((item) => item.emoji)).toEqual(["👌", "👍"]);
	});

	it("a weight code read that the model dropped is asked about, not logged as food alone", async () => {
		h = await harness([
			{ sure: true, parts: [part("food", "tuna and rice"), part("food", "rice")], alternatives: [] },
			{ verdict: "not body" },
		]);
		await h.workflows.take(h.message(115, "tuna and rice on the lunch and I saw tuna weight 70 kg"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("A body weight of 70.0 kg");
		expect(weightsOf(h)).toEqual([]);
	});

	it("a typed no to a weight question picks not a weight, and the food is said once and nothing is re-read", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "70 kg", { value: 70, unit: "kg", fromDraft: true }), part("food", "tuna and rice"), part("food", "tuna")], alternatives: [] },
			{ verdict: "not body" },
		]);
		await h.workflows.take(h.message(110, "tuna and rice on the lunch and I saw tuna weight 70 kg"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		expect(await h.runtime().answer(Number(question?.task_id), Number(question?.id), "no")).toBe("delivered");
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Logging food is not supported yet, so nothing was saved.", replyTo: 110 });
		expect(weightsOf(h)).toEqual([]);
		expect(h.calls).toHaveLength(2);
	});

	it("a typed yes to a weight question stores the weight, and the food is said after it", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "70 kg", { value: 70, unit: "kg", fromDraft: true }), part("food", "tuna and rice")], alternatives: [] },
			{ verdict: "not body" },
		]);
		await h.workflows.take(h.message(111, "tuna and rice on the lunch and I saw tuna weight 70 kg"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		expect(await h.runtime().answer(Number(question?.task_id), Number(question?.id), "Yes")).toBe("delivered");
		// The question went out first; the weight and the food are the two replies after it.
		await waitFor(() => h.sent.length === 3);
		expect(h.sent.slice(1).map((sent) => sent.text).sort()).toEqual(
			["Got it: 70.0 kg today", "Logging food is not supported yet, so nothing was saved."].sort(),
		);
		expect(h.sent.slice(1).every((sent) => sent.replyTo === 111)).toBe(true);
		expect(weightsOf(h)).toEqual([70]);
	});

	it("a weight in a typed comment is never stored: it is asked again with its buttons", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "70 kg", { value: 70, unit: "kg", fromDraft: true })], alternatives: [] },
			{ verdict: "not body" },
			{ sure: true, parts: [part("weight", "70 kg", { value: 70, unit: "kg" })], alternatives: [] },
		]);
		await h.workflows.take(h.message(112, "70 kg"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		const first = h.db.prepare("SELECT id, task_id FROM questions").get();
		await h.runtime().answer(Number(first?.task_id), Number(first?.id), "it is the tuna weight, 70 kg");
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 2);
		await h.sweep();
		expect(weightsOf(h)).toEqual([]);
		expect(h.sent.at(-1)?.markup).toBeDefined();
	});

	it("a weight the model reads twice is asked about once, and a typed no says it is not logged", async () => {
		h = await harness([
			{
				sure: true,
				parts: [part("weight", "45 kg", { value: 45, unit: "kg", fromDraft: true }), part("weight", "my wife weight is 45 kg", { value: 45, unit: "kg" })],
				alternatives: [],
			},
			{ verdict: "not body" },
		]);
		await h.workflows.take(h.message(113, "And my wife weight is 45 kg"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		expect(h.sent).toHaveLength(1);
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("A body weight of 45.0 kg");
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		await h.runtime().answer(Number(question?.task_id), Number(question?.id), "no");
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: CONFIG.weight.notBodyWeightText, replyTo: 113 });
		expect(weightsOf(h)).toEqual([]);
	});

	it("two weights in one message: asked which one is the body weight, and only the one chosen is stored", async () => {
		h = await harness([
			{
				sure: true,
				parts: [part("weight", "70 kg", { value: 70, unit: "kg", fromDraft: false }), part("weight", "72 kg", { value: 72, unit: "kg", fromDraft: false })],
				alternatives: [],
			},
		]);
		await h.workflows.take(h.message(95, "70 kg, then 72 kg"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		expect(h.sent).toHaveLength(1);
		expect(h.sent[0]?.text).toBe(CONFIG.weight.chooseText);
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("70.0 kg");
		expect(JSON.stringify(h.sent[0]?.markup)).toContain("72.0 kg");
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		await h.runtime().answer(Number(question?.task_id), Number(question?.id), "72.0 kg");
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Got it: 72.0 kg today" });
		expect(weightsOf(h)).toEqual([72]);
	});

	it("a reading that breaks its schema once is read again, and the reading goes on", async () => {
		h = await harness([
			"not json",
			{ sure: true, parts: [part("weight", "70.2 kg", { value: 70.2, unit: "kg", fromDraft: true })], alternatives: [] },
			{ verdict: "body" },
		]);
		await h.workflows.take(h.message(10, "70.2 kg today"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: "Got it: 70.2 kg today", replyTo: 10 });
		expect(h.calls).toHaveLength(3);
	});

	it("a reading that breaks its schema on every try is reported, and nothing is logged", async () => {
		h = await harness(["not json", "not json"]);
		await h.workflows.take(h.message(12, "70.2 kg today"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.intake.readFailedText, replyTo: 12 });
		expect(h.calls).toHaveLength(2);
		expect(weightsOf(h)).toEqual([]);
	});
});

describe("the workflow entry points", () => {
	it("the reading and the trend are the kinds, and building them makes no model call", () => {
		const scratch = testDatabase();
		const runtime = (): Runtime => {
			throw new Error("not used");
		};
		const built = workflowsOf({ db: scratch.db, log: fakeLog(), now: () => new Date(START), ports: {}, runtime }, () => {
			throw new Error("no model call while building");
		});
		expect(built.kinds.map((kind) => kind.name)).toEqual(["reading", "trend", "weight", "weight-amend"]);
		expect(built.stepOf?.({ id: 1, kind: "weight@1", step: "reply", status: "running" })?.n).toBe(2);
		expect(built.stepOf?.({ id: 1, kind: "reading@1", step: "read", status: "running" })).toBeUndefined();
		scratch.remove();
	});

	it("with no workflows the host has no kinds, and a message is taken and dropped", async () => {
		expect(noWorkflows().kinds).toEqual([]);
		await expect(noWorkflows().take({ chatId: 1, messageId: 2, text: "hi", command: undefined, replyTo: undefined, sentAt: "2026-12-15T08:00:00.000Z" })).resolves.toBeUndefined();
	});
});

describe("two weights in one message, when code is sure which one is yours", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	it("bench press 120 kg, then I weigh 80 kg: the model is unsure, and only 80 kg is asked about, and choosing it stores 80 only", async () => {
		const weight = (value: number) => part("weight", `${value} kg`, { value, unit: "kg" });
		h = await harness([
			{
				sure: false,
				parts: [weight(120)],
				alternatives: [
					{ label: "the bench press is 120 kg", parts: [weight(120)] },
					{ label: "my body weight is 120 kg", parts: [weight(120)] },
				],
			},
			{ verdict: "body" },
		]);
		await h.workflows.take(h.message(30, "bench press 120 kg,I weigh 80 kg"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		await h.sweep();
		expect(h.sent).toHaveLength(1);
		expect(h.sent[0]).toMatchObject({ text: CONFIG.weight.askText, replyTo: 30 });
		const label = CONFIG.weight.askWeightLabel.replace("{kg}", "80.0");
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(label);
		expect(JSON.stringify(h.sent[0]?.markup)).not.toContain("120.0");
		const question = h.db.prepare("SELECT id, task_id FROM questions").get();
		expect(await h.runtime().answer(Number(question?.task_id), Number(question?.id), label)).toBe("delivered");
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM weights").get()?.n === 1);
		expect(h.db.prepare("SELECT kg FROM weights ORDER BY id").all().map((row) => Number(row.kg))).toEqual([80]);
	});
	it("after a comment, the comment's reading decides: a weight you type is asked about, not code's first choice", async () => {
		const weight = (value: number) => part("weight", `${value} kg`, { value, unit: "kg" });
		h = await harness([
			{ sure: false, parts: [weight(120)], alternatives: [{ label: "a lift", parts: [weight(120)] }, { label: "a body weight", parts: [weight(120)] }] },
			{ verdict: "body" },
			{ sure: true, parts: [weight(81)], alternatives: [] },
		]);
		await h.workflows.take(h.message(31, "bench press 120 kg,I weigh 80 kg"));
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 1);
		const first = h.db.prepare("SELECT id, task_id FROM questions").get();
		expect(await h.runtime().answer(Number(first?.task_id), Number(first?.id), "no, I weigh 81 kg")).toBe("delivered");
		await waitFor(() => h.db.prepare("SELECT count(*) AS n FROM questions").get()?.n === 2);
		await h.sweep();
		const asked = JSON.stringify(h.sent.at(-1)?.markup);
		expect(asked).toContain(CONFIG.weight.askWeightLabel.replace("{kg}", "81.0"));
		expect(asked).not.toContain(CONFIG.weight.askWeightLabel.replace("{kg}", "80.0"));
	});
});
