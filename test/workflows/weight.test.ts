import { afterEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { draftOf } from "../../src/intake/draft.ts";
import { createTask } from "../../src/store/tasks.ts";
import { recordWeight } from "../../src/store/weights.ts";
import { testDatabase, waitFor } from "../channels/telegram/fakes.ts";
import { harness, type Harness, part, START } from "./harness.ts";

describe("the weight workflow, end to end on a real runtime", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	function weights(): Array<{ kg: number; task_id: string | null }> {
		return h.db.prepare("SELECT kg, task_id FROM weights ORDER BY id").all().map((row) => ({ kg: Number(row.kg), task_id: row.task_id === null ? null : String(row.task_id) }));
	}

	it("70.2 kg today is stored, replied to with what was stored, and its close is kept as a private summary", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "70.2 kg", { value: 70.2, unit: "kg", fromDraft: true })], alternatives: [] },
			{ reply: "Got it: 70.2 kg today." },
		]);
		await h.workflows.take(h.message(10, "70.2 kg today"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ chatId: 1, text: "Got it: 70.2 kg today.", replyTo: 10 });
		expect(weights().map((row) => row.kg)).toEqual([70.2]);
		const summary = h.db.prepare("SELECT body, label FROM task_summaries").get();
		expect(summary?.label).toBe("private");
		expect(String(summary?.body).split("\n")).toEqual(["Weight logged: 70.2 kg.", expect.any(String), "Reply: Got it: 70.2 kg today."]);
	});

	it("a weight in pounds is stored in kilograms, and the reply is given the kilograms", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "154 lb", { value: 154, unit: "lb", fromDraft: true })], alternatives: [] },
			{ reply: "Got it: 69.9 kg today." },
		]);
		expect(draftOf("154 lb")[0]?.value).toBe(154);
		await h.workflows.take(h.message(11, "154 lb"));
		await waitFor(() => h.sent.length === 1);
		expect(weights()[0]?.kg).toBeCloseTo(154 * CONFIG.weight.kgPerPound, 9);
		expect(h.calls[1]?.items.map((item) => item.text).join("\n")).toContain("Got it: 69.9 kg today");
	});

	it("a reply with a number the facts do not have is written again, and the facts are the reply when it fails again", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "70.2 kg", { value: 70.2, unit: "kg", fromDraft: true })], alternatives: [] },
			{ reply: "You weigh 71 kg." },
			{ reply: "Thanks, 71 kg." },
		]);
		await h.workflows.take(h.message(12, "70.2 kg today"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]?.text).toBe("Got it: 70.2 kg today");
		expect(h.calls).toHaveLength(3);
		expect(h.db.prepare("SELECT workflow FROM lesson_candidates").all()).toEqual([{ workflow: "weight" }]);
		expect(weights().map((row) => row.kg)).toEqual([70.2]);
	});

	it("a message split into a weight and food gets one reply per part, each to the message", async () => {
		h = await harness([
			{
				sure: true,
				parts: [part("weight", "70.2 kg", { value: 70.2, unit: "kg", fromDraft: true }), part("food", "2 eggs")],
				alternatives: [],
			},
			{ reply: "Got it: 70.2 kg today." },
		]);
		await h.workflows.take(h.message(13, "70.2 kg today and 2 eggs"));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent.map((item) => [item.text, item.replyTo]).sort()).toEqual([
			["Got it: 70.2 kg today.", 13],
			["Noted (food).", 13],
		]);
	});

	it("/trend computes the average and the change in code, and the model replies with them", async () => {
		h = await harness([{ reply: "Average over the last 7 days: 70.2 kg, from 2 weights. Change over that time: -0.4 kg." }]);
		// Each weight is stored by its own task, as in the app: one task stores one weight.
		const seeded: Array<[string, number, number]> = [["801", 1, 70.0], ["802", 2, 70.4], ["803", 10, 90]];
		for (const [task, daysAgo, kg] of seeded) {
			createTask(h.db, { id: task, plan: {}, at: new Date(START).toISOString() });
			recordWeight(h.db, { task, at: new Date(START - daysAgo * 86_400_000).toISOString(), kg });
		}
		await h.workflows.take(h.message(14, "/trend weight", { command: "trend" }));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: "Average over the last 7 days: 70.2 kg, from 2 weights. Change over that time: -0.4 kg.", replyTo: 14 });
		expect(h.decisions("binding")[0]?.detail).toMatchObject({ rule: "command" });
		expect(h.calls[0]?.items.map((item) => item.text).join("\n")).toContain("Change over that time: -0.4 kg.");
	});

	it("how's my weight going? is a question about the trend, so the trend answers it", async () => {
		h = await harness([
			{ sure: true, parts: [part("question or request", "how's my weight going?")], alternatives: [] },
			{ reply: "No weight in the last 7 days." },
		]);
		await h.workflows.take(h.message(15, "how's my weight going?"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: "No weight in the last 7 days.", replyTo: 15 });
	});
});

describe("storing a weight", () => {
	it("a step that runs again stores its weight once", () => {
		const scratch = testDatabase();
		createTask(scratch.db, { id: "5", plan: {}, at: "2026-12-15T08:00:00.000Z" });
		recordWeight(scratch.db, { task: "5", at: "2026-12-15T08:00:00.000Z", kg: 70.2 });
		recordWeight(scratch.db, { task: "5", at: "2026-12-15T08:00:00.000Z", kg: 70.2 });
		expect(scratch.db.prepare("SELECT count(*) AS n FROM weights").get()?.n).toBe(1);
		scratch.remove();
	});
});
