import { afterEach, describe, expect, it } from "vitest";
import { kgOf } from "../../../src/workflows/weight/kg.ts";
import { createTask } from "../../../src/store/tasks.ts";
import { recordWeight } from "../../../src/store/weights.ts";
import { testDatabase, waitFor } from "../../channels/telegram/fakes.ts";
import { harness, type Harness, part, START } from "../harness.ts";

describe("a weight in pounds is kept in kilograms, rounded to one decimal", () => {
	it("rounds a pound weight and keeps a kilogram weight as it is", () => {
		expect(kgOf(165, "lb")).toBe(74.8);
		expect(kgOf(154, "lb")).toBe(69.9);
		expect(kgOf(70.2, "kg")).toBe(70.2);
	});
});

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

	it("a weight in pounds is stored in kilograms, and the reply gives the kilograms", async () => {
		h = await harness([
			{ sure: true, parts: [part("weight", "154 lb")], alternatives: [] },
			{ actions: [{ sure: true, action: "log", value: 154, unit: "lb", quote: "154 lb" }] },
		]);
		await h.workflows.take(h.message(11, "154 lb"));
		await waitFor(() => h.sent.length === 1);
		expect(weights()[0]?.kg).toBe(69.9);
		expect(h.sent[0]?.text).toBe("Got it: 69.9 kg today");
	});

	it("/trend computes the average and the change in code, and the model replies with them, marked done", async () => {
		h = await harness([{ reply: "Average over the last 7 days: 70.2 kg, from 2 weights. Change over that time: -0.4 kg." }]);
		// Each weight is stored by its own task, as in the app: one task stores one weight.
		const seeded: Array<[string, number, number]> = [["801", 1, 70.0], ["802", 2, 70.4], ["803", 10, 90]];
		for (const [task, daysAgo, kg] of seeded) {
			createTask(h.db, { id: task, plan: {}, at: new Date(START).toISOString() });
			recordWeight(h.db, { task, at: new Date(START - daysAgo * 86_400_000).toISOString(), kg });
		}
		await h.workflows.take(h.message(14, "/trend weight", { command: "trend" }));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: expect.stringMatching(/^Average over the last 7 days: 70\.2 kg, from 2 weights\. Change over that time: -0\.4 kg\.\n\n/), replyTo: 14 });
		expect(h.decisions("binding")[0]?.detail).toMatchObject({ rule: "command" });
		expect(h.calls[0]?.items.map((item) => item.text).join("\n")).toContain("Change over that time: -0.4 kg.");
		await waitFor(() => h.reactions.length === 2);
		expect(h.reactions.map((item) => item.emoji)).toEqual(["👌", "👍"]);
	});

	it("the trend reply ends with the stored weights, one line per day, oldest first, and leaves out a superseded weight", async () => {
		h = await harness([{ reply: "Average over the last 7 days: 70.2 kg, from 2 weights." }]);
		const seeded: Array<[string, number, number]> = [["811", 2, 70.4], ["812", 1, 70.0], ["813", 3, 75.0], ["814", 10, 90]];
		for (const [task, daysAgo, kg] of seeded) {
			createTask(h.db, { id: task, plan: {}, at: new Date(START).toISOString() });
			recordWeight(h.db, { task, at: new Date(START - daysAgo * 86_400_000).toISOString(), kg });
		}
		// The 75.0 kg weight was replaced by a later task, so it is not a current weight any more.
		createTask(h.db, { id: "815", plan: {}, at: new Date(START).toISOString() });
		h.db.prepare("UPDATE weights SET superseded_by = '815' WHERE task_id = '813'").run();
		await h.workflows.take(h.message(16, "/trend weight", { command: "trend" }));
		await waitFor(() => h.sent.length === 1);
		const lines = String(h.sent[0]?.text).split("\n");
		expect(lines[0]).toBe("Average over the last 7 days: 70.2 kg, from 2 weights.");
		expect(lines[1]).toBe("");
		expect(lines[2]).toBe("Your weights, last 7 days:");
		expect(lines.slice(3)).toEqual([expect.stringMatching(/^\w{3} \d{1,2} \w{3}: 70\.4 kg$/), expect.stringMatching(/^\w{3} \d{1,2} \w{3}: 70\.0 kg$/)]);
		expect(h.sent[0]?.text).not.toContain("75.0");
	});

	it("how's my weight going? is a question about the trend, so the trend answers it", async () => {
		h = await harness([
			{ sure: true, parts: [part("question or request", "how's my weight going?")], alternatives: [] },
			{ reply: "No weight in the last 7 days." },
		]);
		await h.workflows.take(h.message(15, "how's my weight going?"));
		await waitFor(() => h.sent.length === 1);
		expect(h.sent[0]).toMatchObject({ text: "No weight in the last 7 days.", replyTo: 15 });
		await waitFor(() => h.reactions.length === 2);
		expect(h.reactions.map((item) => item.emoji)).toEqual(["👌", "👍"]);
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
