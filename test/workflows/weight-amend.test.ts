import { afterEach, describe, expect, it } from "vitest";
import { checkPlan } from "../../src/core/plan.ts";
import { catalogOf } from "../../src/ops/catalog.ts";
import { weightAmendPlan } from "../../src/plans/weight-amend.ts";
import { createTask } from "../../src/store/tasks.ts";
import { recordWeight, supersedeRow, weightsSince } from "../../src/store/weights.ts";
import type { WorkflowDeps } from "../../src/workflows/deps.ts";
import { fakeLog, testDatabase, waitFor } from "../channels/telegram/fakes.ts";
import { harness, type Harness, part, START } from "./harness.ts";

/** A weight row as the database holds it: its kilograms, the task that stored it, and the task that replaced it. */
interface Row {
	kg: number;
	task: string;
	by: string | null;
	at: string;
}

const READING = { sure: true, parts: [part("weight", "70.2 kg", { value: 70.2, unit: "kg", fromDraft: true })], alternatives: [] };
const BODY = { verdict: "body" };
const change = (value: number) => ({ change: "replace", value, unit: "kg" });
/** A model's change with no unit: the follow-up wrote none, so code picks the unit. */
const noUnit = (value: number) => ({ change: "replace", value });
/** A reading of a weight the user logged, as the model gives it. */
const reading = (value: number, unit: "kg" | "lb" = "kg") => ({ sure: true, parts: [part("weight", `${value} ${unit}`, { value, unit, fromDraft: true })], alternatives: [] });

/** The message id the bot's first reply to a text got: the fake chat numbers its sends from 1001. */
function idOf(h: Harness, prefix: string): number {
	const index = h.sent.findIndex((sent) => sent.text.startsWith(prefix));
	if (index < 0) throw new Error(`no reply starts with ${prefix}`);
	return 1001 + index;
}

describe("a follow-up to a weight amends it", () => {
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

	/** Logs 70.2 kg, and waits for its reply. */
	async function logWeight(): Promise<void> {
		await h.workflows.take(h.message(10, "70.2 kg today"));
		await waitFor(() => h.sent.length === 1);
	}

	it("no, 72.0 to the weight's reply replaces the weight: the old row is superseded, the new row keeps its time, and the reply says the change", async () => {
		h = await harness([READING, BODY, change(72), { reply: "Here is your trend." }]);
		await logWeight();
		await h.workflows.take(h.message(11, "no, 72.0", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Changed: 72.0 kg today", replyTo: 11 });
		const [old, fresh] = rows();
		expect(old).toMatchObject({ kg: 70.2, by: fresh?.task });
		expect(fresh).toMatchObject({ kg: 72, by: null, at: old?.at });
		await h.workflows.take(h.message(12, "/trend weight", { command: "trend" }));
		await waitFor(() => h.sent.length === 3);
		expect(h.calls.at(-1)?.items.map((item) => item.text).join("\n")).toContain("Average over the last 7 days: 72.0 kg, from 1 weights.");
	});

	it("a reply that the weight was not yours removes it: the row is superseded and no row is added, so the trend leaves it out", async () => {
		h = await harness([READING, BODY, { change: "remove" }]);
		await logWeight();
		await h.workflows.take(h.message(11, "that wasn't me", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Removed the weight of today.", replyTo: 11 });
		expect(rows()).toMatchObject([{ kg: 70.2, by: expect.any(String) as unknown as string }]);
		expect(rows()).toHaveLength(1);
		expect(weightsSince(h.db, "2026-01-01T00:00:00.000Z")).toEqual([]);
	});

	it("a correction of a correction supersedes the last row, and the trend uses the newest weight", async () => {
		h = await harness([READING, BODY, change(72), change(72.5)]);
		await logWeight();
		await h.workflows.take(h.message(11, "no, 72.0", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		await h.workflows.take(h.message(12, "no, 72.5", { replyTo: idOf(h, "Changed: 72.0") }));
		await waitFor(() => h.sent.length === 3);
		expect(h.sent[2]).toMatchObject({ text: "Changed: 72.5 kg today", replyTo: 12 });
		const chain = rows();
		expect(chain.map((row) => row.kg)).toEqual([70.2, 72, 72.5]);
		expect(chain[0]?.by).toBe(chain[1]?.task);
		expect(chain[1]?.by).toBe(chain[2]?.task);
		expect(chain[2]?.by).toBeNull();
		expect(weightsSince(h.db, "2026-01-01T00:00:00.000Z").map((row) => row.kg)).toEqual([72.5]);
	});

	it("a value the follow-up does not write is not stored: nothing changes, and the follow-up is read as a new message", async () => {
		h = await harness([READING, BODY, change(99), { sure: true, parts: [part("feedback", "no, 72.0")], alternatives: [] }]);
		await logWeight();
		await h.workflows.take(h.message(11, "no, 72.0", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		expect(rows()).toMatchObject([{ kg: 70.2, by: null }]);
		expect(h.db.prepare("SELECT count(*) AS n FROM tasks WHERE plan LIKE '%reading@1%'").get()?.n).toBe(2);
	});

	it("a follow-up after a restart still amends, and no task is left waiting", async () => {
		h = await harness([READING, BODY, change(72)]);
		await logWeight();
		await h.reopen();
		await h.workflows.take(h.message(11, "no, 72.0", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Changed: 72.0 kg today" });
		const live = await h.runtime().live();
		expect(live.filter((task) => task.status === "waiting")).toEqual([]);
	});

	it("a message within the window after a weight amends it, and a none change is read as a new message", async () => {
		h = await harness([READING, BODY, { change: "none" }, { sure: true, parts: [part("feedback", "a note")], alternatives: [] }]);
		await logWeight();
		await h.workflows.take(h.message(11, "a note"));
		await waitFor(() => h.sent.length === 2);
		expect(h.decisions("binding").at(-1)).toMatchObject({ detail: { rule: "recent" } });
		expect(rows()).toMatchObject([{ kg: 70.2, by: null }]);
	});

	it("a none change to a follow-up, then a later message in the window, amends the weight the chain holds", async () => {
		h = await harness([READING, BODY, { change: "none" }, { sure: true, parts: [part("food", "a banana")], alternatives: [] }, change(72)]);
		await logWeight();
		await h.workflows.take(h.message(11, "also tomorrow", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		await h.workflows.take(h.message(12, "no, 72.0"));
		await waitFor(() => h.sent.length === 3);
		expect(h.sent[2]).toMatchObject({ text: "Changed: 72.0 kg today", replyTo: 12 });
		expect(rows().map((row) => row.kg)).toEqual([70.2, 72]);
		expect(rows()[0]?.by).toBe(rows()[1]?.task);
	});

	it("a message within the window never removes the weight, even when the model reads a removal: it is read as a new message", async () => {
		h = await harness([READING, BODY, { change: "remove" }, { sure: true, parts: [part("feedback", "no")], alternatives: [] }]);
		await logWeight();
		await h.workflows.take(h.message(11, "no"));
		await waitFor(() => h.sent.length === 2);
		expect(h.decisions("binding").at(-1)).toMatchObject({ detail: { rule: "recent" } });
		expect(rows()).toMatchObject([{ kg: 70.2, by: null }]);
	});

	it("an unrelated message after a removal, inside the window, is read as a new message", async () => {
		h = await harness([READING, BODY, { change: "remove" }, { change: "none" }, { sure: true, parts: [part("feedback", "2 eggs and toast")], alternatives: [] }]);
		await logWeight();
		await h.workflows.take(h.message(11, "that wasn't me", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		await h.workflows.take(h.message(12, "2 eggs and toast"));
		await waitFor(() => h.sent.length === 3);
		expect(h.decisions("binding").at(-1)).toMatchObject({ detail: { rule: "recent" } });
		expect(h.sent.at(-1)?.text).not.toBe("That weight was removed already, so nothing changed.");
		// The first reading (the weight's own message) and the new one for the unrelated message.
		expect(h.db.prepare("SELECT count(*) AS n FROM tasks WHERE plan LIKE '%reading@1%'").get()?.n).toBe(2);
		expect(rows()).toHaveLength(1);
	});

	it("no 72 within the window, not a reply, with no unit, amends the weight: the unit is kg, nearest the current weight", async () => {
		h = await harness([READING, BODY, noUnit(72)]);
		await logWeight();
		await h.workflows.take(h.message(11, "no 72"));
		await waitFor(() => h.sent.length === 2);
		expect(h.sent[1]).toMatchObject({ text: "Changed: 72.0 kg today" });
		expect(h.logEvents).toContainEqual(expect.objectContaining({ code: "change.replace" }));
		expect(weightsSince(h.db, "2026-01-01T00:00:00.000Z").map((row) => row.kg)).toEqual([72]);
	});

	it("after a removal, a new weight within the window, not a reply, is read as a new message: it is stored, and the model is not asked about a change", async () => {
		h = await harness([READING, BODY, { change: "remove" }, reading(80), BODY]);
		await logWeight();
		await h.workflows.take(h.message(11, "that wasn't me", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		const before = h.calls.length;
		await h.workflows.take(h.message(12, "my weight is 80 kg"));
		await waitFor(() => h.sent.length === 3);
		expect(h.sent[2]?.text).toContain("80.0 kg");
		expect(h.sent.some((sent) => sent.text === "That weight was removed already, so nothing changed.")).toBe(false);
		expect(h.logEvents).toContainEqual(expect.objectContaining({ code: "change.none.gone_not_reply" }));
		// The new message is read as a reading and its body check: two calls, and no change call.
		expect(h.calls.length - before).toBe(2);
	});

	it("a reply that removes a weight removed already says so, and changes nothing", async () => {
		h = await harness([READING, BODY, { change: "remove" }, { change: "remove" }]);
		await logWeight();
		await h.workflows.take(h.message(11, "that wasn't me", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		await h.workflows.take(h.message(12, "remove it", { replyTo: idOf(h, "Removed the weight") }));
		await waitFor(() => h.sent.length === 3);
		expect(h.sent[2]).toMatchObject({ text: "That weight was removed already, so nothing changed.", replyTo: 12 });
		expect(rows()).toHaveLength(1);
	});

	it("a reply with a new weight to a weight removed already is read as a new message, and the new weight is stored", async () => {
		h = await harness([READING, BODY, { change: "remove" }, change(80), reading(80), BODY]);
		await logWeight();
		await h.workflows.take(h.message(11, "that wasn't me", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		await h.workflows.take(h.message(12, "my weight is 80 kg", { replyTo: idOf(h, "Removed the weight") }));
		await waitFor(() => h.sent.length === 3);
		expect(h.sent[2]?.text).toContain("80.0 kg");
		expect(h.sent.some((sent) => sent.text === "That weight was removed already, so nothing changed.")).toBe(false);
		expect(weightsSince(h.db, "2026-01-01T00:00:00.000Z").map((row) => row.kg)).toEqual([80]);
	});

	it("after a removal and a new weight, no 81 within the window amends the new weight", async () => {
		h = await harness([READING, BODY, { change: "remove" }, reading(80), BODY, noUnit(81)]);
		await logWeight();
		await h.workflows.take(h.message(11, "that wasn't me", { replyTo: idOf(h, "Got it") }));
		await waitFor(() => h.sent.length === 2);
		await h.workflows.take(h.message(12, "my weight is 80 kg"));
		await waitFor(() => h.sent.length === 3);
		await h.workflows.take(h.message(13, "no 81"));
		await waitFor(() => h.sent.length === 4);
		expect(h.sent[3]).toMatchObject({ text: "Changed: 81.0 kg today" });
		expect(weightsSince(h.db, "2026-01-01T00:00:00.000Z").map((row) => row.kg)).toEqual([81]);
	});

	it("every bound message writes its binding code to the log", async () => {
		h = await harness([READING, BODY]);
		await logWeight();
		expect(h.logEvents).toContainEqual(expect.objectContaining({ level: "info", component: "intake", code: "bound.read" }));
		await h.workflows.take(h.message(11, "a note"));
		await waitFor(() => h.sent.length === 2);
		expect(h.logEvents.filter((event) => event.code === "bound.recent")).toHaveLength(1);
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
		// The second correction found the weight before the first was applied, so it names the first row.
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

describe("the weight amendment's plan", () => {
	it("the amend plan passes the plan check against the catalog", () => {
		const scratch = testDatabase();
		const deps: WorkflowDeps = { db: scratch.db, log: fakeLog(), gateway: () => { throw new Error("no model"); }, now: () => new Date(START), ports: {}, runtime: () => { throw new Error("no runtime"); } };
		expect(checkPlan(weightAmendPlan, catalogOf(deps, () => ({ name: "reading", version: 1, first: "read", phases: {} })))).toEqual([]);
		scratch.remove();
	});
});
