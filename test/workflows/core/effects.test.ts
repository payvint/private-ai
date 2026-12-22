import { afterEach, describe, expect, it } from "vitest";
import { planKind } from "../../../src/core/plan-runner.ts";
import { catalogOf } from "../../../src/workflows/core/catalog.ts";
import { weightPlan } from "../../../src/workflows/weight/workflow-v1.ts";
import type { WorkflowDeps } from "../../../src/workflows/core/deps.ts";
import { effectsFor, recordingEffects } from "../../../src/workflows/core/effects.ts";
import { questionLog } from "../../../src/store/questions.ts";
import { createTask } from "../../../src/store/tasks.ts";
import { foodDefault, mealOf } from "../../../src/store/meals.ts";
import { recordWeight } from "../../../src/store/weights.ts";
import { fakeLog, testDatabase, waitFor } from "../../channels/telegram/fakes.ts";
import { fakeChat } from "../fakes.ts";
import { harness, type Harness, part, START } from "../harness.ts";

const AT = Date.UTC(2026, 11, 15, 8);
const WEIGHT_INPUT = { chatId: 1, messageId: 21, value: 70, unit: "kg" };

function setup() {
	const scratch = testDatabase();
	const chat = fakeChat();
	const deps: WorkflowDeps = {
		db: scratch.db,
		log: fakeLog(),
		gateway: () => {
			throw new Error("no model in these tests");
		},
		now: () => new Date(AT),
		ports: { notify: chat.notify, react: chat.react },
		runtime: () => {
			throw new Error("no runtime in these tests");
		},
	};
	return { scratch, chat, deps, db: scratch.db };
}

function count(db: ReturnType<typeof testDatabase>["db"], table: string): number {
	return Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n);
}

describe("the side effects of a step (ticket 41)", () => {
	it("the weight plan with the recording effects writes nothing and sends nothing, and lists its effects in order", async () => {
		const { scratch, chat, deps, db } = setup();
		createTask(db, { id: "5", plan: {}, at: new Date(AT).toISOString() });
		const recording = recordingEffects();
		const kind = planKind("weight", 1, weightPlan, catalogOf(deps), { db, now: deps.now, effectsFor: () => recording.effects });
		const context = { task: 5, input: WEIGHT_INPUT };
		await kind.phases.store?.(context);
		await kind.phases.reply?.(context);
		expect(recording.calls.map((call) => call.kind)).toEqual(["storeWeight", "reply", "react"]);
		expect(recording.calls[0]?.args).toEqual([70, "kg", new Date(AT).toISOString()]);
		expect(recording.calls[1]?.args[1]).toBe("Got it: 70.0 kg today");
		expect(count(db, "weights")).toBe(0);
		expect(count(db, "effects")).toBe(0);
		expect(chat.sent).toEqual([]);
		expect(chat.reactions).toEqual([]);
		scratch.remove();
	});

	it("a step that runs again after a crash does not store or reply twice", async () => {
		const { scratch, chat, deps, db } = setup();
		createTask(db, { id: "5", plan: {}, at: new Date(AT).toISOString() });
		const kind = planKind("weight", 1, weightPlan, catalogOf(deps), { db, now: deps.now, effectsFor: (task, step) => effectsFor(deps, task, step) });
		const context = { task: 5, input: WEIGHT_INPUT };
		await kind.phases.store?.(context);
		// A crash after the effect and before the step's outputs are saved: the step runs its op again.
		db.prepare("DELETE FROM step_results WHERE step_id = 'store'").run();
		expect(await kind.phases.store?.(context)).toEqual({ move: "next", to: "reply" });
		expect(count(db, "weights")).toBe(1);
		await kind.phases.reply?.(context);
		db.prepare("DELETE FROM step_results WHERE step_id = 'reply'").run();
		await kind.phases.reply?.(context);
		expect(chat.sent.map((item) => item.text)).toEqual(["Got it: 70.0 kg today"]);
		expect(chat.reactions.length).toBe(1);
		expect(count(db, "effects")).toBe(3);
		scratch.remove();
	});

	it("an effect is numbered within its step, so the same kind of effect in another step is its own", async () => {
		const { scratch, deps, db } = setup();
		createTask(db, { id: "6", plan: {}, at: new Date(AT).toISOString() });
		const first = effectsFor(deps, 6, "store");
		await first.reply({ chatId: 1, messageId: 2 }, "one");
		await effectsFor(deps, 6, "store").reply({ chatId: 1, messageId: 2 }, "one");
		await effectsFor(deps, 6, "reply").reply({ chatId: 1, messageId: 2 }, "two");
		expect(count(db, "effects")).toBe(2);
		scratch.remove();
	});

	it("a step that runs again with other effects fails, rather than skip a reply", async () => {
		const { scratch, chat, deps, db } = setup();
		createTask(db, { id: "7", plan: {}, at: new Date(AT).toISOString() });
		// The first run started a task as its first effect; the run again would reply there instead.
		db.prepare("INSERT INTO effects (task_id, step_id, n, kind, result, at) VALUES ('7', 'read', 0, 'startTask', '9', 'x')").run();
		await expect(effectsFor(deps, 7, "read").reply({ chatId: 1, messageId: 2 }, "one")).rejects.toThrow("effects.mismatch");
		expect(chat.sent).toEqual([]);
		scratch.remove();
	});
});

describe("a reading whose read phase runs again (ticket 41)", () => {
	let h: Harness;

	afterEach(async () => {
		if (h === undefined) return;
		await h.runtime().close();
		h.db.close();
	});

	it("starts one weight task and stores the weight once", async () => {
		const weight = part("weight", "154 lb");
		h = await harness([
			{ sure: true, parts: [weight], alternatives: [] },
			{ sure: true, parts: [weight], alternatives: [] },
			{ actions: [{ sure: true, action: "log", value: 154, unit: "lb", quote: "154 lb" }] },
		]);
		createTask(h.db, { id: "21", plan: {}, at: new Date(START).toISOString() });
		const reading = h.workflows.kinds.find((kind) => kind.name === "reading");
		const input = {
			chatId: 1,
			messageId: 11,
			text: "154 lb",
		};
		await reading?.phases.read?.({ task: 21, input });
		await reading?.phases.read?.({ task: 21, input });
		await waitFor(() => h.sent.length === 1);
		const weights = h.db.prepare("SELECT count(*) AS n FROM weights").get();
		expect(Number(weights?.n)).toBe(1);
		const started = h.db.prepare("SELECT count(*) AS n FROM tasks WHERE id <> '21'").get();
		expect(Number(started?.n)).toBe(1);
		expect(h.sent.length).toBe(1);
	});

	it("keys the phase after a question by its visit, so a second question's phase still replies", async () => {
		h = await harness([]);
		createTask(h.db, { id: "22", plan: {}, at: new Date(START).toISOString() });
		const reading = h.workflows.kinds.find((kind) => kind.name === "reading");
		const input = { chatId: 1, messageId: 12, text: "hm", drafts: [] };
		const ask = (n: number) => questionLog(h.db).asked(22, "after", `question ${n}`, new Date(START).toISOString());
		const first = ask(1);
		await reading?.phases.after?.({ task: 22, input });
		// The same visit runs again after a crash: nothing new is sent.
		await reading?.phases.after?.({ task: 22, input });
		questionLog(h.db).answered(22, first, "no answer", new Date(START).toISOString());
		ask(2);
		await reading?.phases.after?.({ task: 22, input });
		await waitFor(() => h.sent.length === 2);
		expect(h.sent.length).toBe(2);
	});
});

describe("superseding a weight through the effects (ticket 43)", () => {
	it("a replacement is written once: the old row is superseded and the task's row keeps the old time, and a replay writes nothing", () => {
		const { scratch, deps, db } = setup();
		createTask(db, { id: "5", plan: {}, at: new Date(AT).toISOString() });
		createTask(db, { id: "6", plan: {}, at: new Date(AT).toISOString() });
		recordWeight(db, { task: "5", at: "2026-12-15T07:00:00.000Z", kg: 70.2 });
		const effects = effectsFor(deps, 6, "apply");
		effects.supersedeWeight("5", { kg: 72, at: "2026-12-15T07:00:00.000Z" });
		effectsFor(deps, 6, "apply").supersedeWeight("5", { kg: 72, at: "2026-12-15T07:00:00.000Z" });
		expect(db.prepare("SELECT kg, task_id, superseded_by FROM weights ORDER BY id").all().map((row) => [Number(row.kg), row.task_id, row.superseded_by])).toEqual([
			[70.2, "5", "6"],
			[72, "6", null],
		]);
		expect(count(db, "effects")).toBe(1);
		scratch.remove();
	});

	it("a removal supersedes the row and adds none, and the recording effects only list the call", async () => {
		const { scratch, deps, db } = setup();
		createTask(db, { id: "5", plan: {}, at: new Date(AT).toISOString() });
		createTask(db, { id: "6", plan: {}, at: new Date(AT).toISOString() });
		recordWeight(db, { task: "5", at: "2026-12-15T07:00:00.000Z", kg: 70.2 });
		effectsFor(deps, 6, "apply").supersedeWeight("5", undefined);
		expect(count(db, "weights")).toBe(1);
		expect(db.prepare("SELECT superseded_by FROM weights").get()?.superseded_by).toBe("6");
		const recording = recordingEffects();
		recording.effects.supersedeWeight("5", undefined);
		expect(recording.calls).toEqual([{ kind: "supersedeWeight", args: ["5", undefined] }]);
		scratch.remove();
	});
});

describe("the food effects (ticket 16): a meal is stored once, a replay stores nothing, a default is set once", () => {
	const food = (name: string, grams: number) => ({
		foodId: 3,
		name,
		words: name.toLowerCase(),
		grams,
		lowGrams: grams * 0.95,
		highGrams: grams * 1.05,
		kcal: grams,
		protein: 1,
		fat: 1,
		carbs: 1,
	});

	it("storeMeal writes the meal and its record in one go, and a step that runs again stores nothing twice", () => {
		const { scratch, deps, db } = setup();
		createTask(db, { id: "5", plan: {}, at: new Date(AT).toISOString() });
		effectsFor(deps, 5, "store").storeMeal("2026-12-15T12:00:00.000Z", [food("Rice", 150)]);
		effectsFor(deps, 5, "store").storeMeal("2026-12-15T12:00:00.000Z", [food("Rice", 150)]);
		expect(count(db, "meals")).toBe(1);
		expect(count(db, "meal_items")).toBe(1);
		expect(count(db, "effects")).toBe(1);
		expect(mealOf(db, "5")?.items.map((row) => row.grams)).toEqual([150]);
		scratch.remove();
	});

	it("supersedeMeal replaces the meal of another task once, and a removal supersedes with nothing added", () => {
		const { scratch, deps, db } = setup();
		for (const id of ["5", "6", "7"]) createTask(db, { id, plan: {}, at: new Date(AT).toISOString() });
		effectsFor(deps, 5, "store").storeMeal("2026-12-15T12:00:00.000Z", [food("Rice", 150)]);
		effectsFor(deps, 6, "fix").supersedeMeal("5", { at: "2026-12-15T12:00:00.000Z", items: [food("Rice", 200)] });
		effectsFor(deps, 6, "fix").supersedeMeal("5", { at: "2026-12-15T12:00:00.000Z", items: [food("Rice", 200)] });
		expect(mealOf(db, "5")?.supersededBy).toBe("6");
		expect(mealOf(db, "6")?.items.map((row) => row.grams)).toEqual([200]);
		effectsFor(deps, 7, "remove").supersedeMeal("6", undefined);
		expect(mealOf(db, "6")?.supersededBy).toBe("7");
		expect(mealOf(db, "7")).toBeUndefined();
		expect(count(db, "meals")).toBe(2);
		const recording = recordingEffects();
		recording.effects.supersedeMeal("5", undefined);
		recording.effects.storeMeal("2026-12-15T12:00:00.000Z", []);
		recording.effects.setFoodDefault(3, 120);
		expect(recording.calls.map((call) => call.kind)).toEqual(["supersedeMeal", "storeMeal", "setFoodDefault"]);
		scratch.remove();
	});

	it("setFoodDefault sets the default grams once for the step, and a replay sets nothing", () => {
		const { scratch, deps, db } = setup();
		createTask(db, { id: "5", plan: {}, at: new Date(AT).toISOString() });
		effectsFor(deps, 5, "default").setFoodDefault(3, 120);
		effectsFor(deps, 5, "default").setFoodDefault(3, 120);
		expect(foodDefault(db, 3)).toBe(120);
		expect(count(db, "effects")).toBe(1);
		scratch.remove();
	});

	it("a feedback is stored once by its step, also when the step runs again", () => {
		const { scratch, deps, db } = setup();
		const entry = { chatId: 1, messageId: 30, text: "the label is wrong", at: new Date(AT).toISOString() };
		effectsFor(deps, 8, "read").storeFeedback(entry);
		// A step that runs again after a crash makes the same effects again: the recorded one is not repeated.
		effectsFor(deps, 8, "read").storeFeedback(entry);
		expect(count(db, "feedback")).toBe(1);
		expect(count(db, "effects")).toBe(1);
		scratch.remove();
	});
});
