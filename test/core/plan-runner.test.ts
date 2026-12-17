import { describe, expect, it } from "vitest";
import { planKind, positionOf, positionOfKind } from "../../src/core/plan-runner.ts";
import type { Op } from "../../src/core/ops.ts";
import { createTask } from "../../src/store/tasks.ts";
import { catalogOf } from "../../src/ops/catalog.ts";
import type { WorkflowDeps } from "../../src/workflows/deps.ts";
import { effectsFor } from "../../src/workflows/effects.ts";
import { weightPlan } from "../../src/plans/weight.ts";
import { trendPlan } from "../../src/plans/trend.ts";
import { fakeLog, testDatabase } from "../channels/telegram/fakes.ts";
import { fakeChat } from "../workflows/fakes.ts";

const AT = Date.UTC(2026, 11, 15, 8);
const WEIGHT_INPUT = { chatId: 1, messageId: 21, value: 70, unit: "kg" };

function setup() {
	const scratch = testDatabase();
	const chat = fakeChat();
	const deps = {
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

/** The step host the runner gets: the database, the clock, and the real effects of each step (ticket 41). */
function stepsOf(deps: WorkflowDeps) {
	return { db: deps.db, now: deps.now, effectsFor: (task: number, step: string) => effectsFor(deps, task, step) };
}

/** The catalog with one op counted, so a test can see how often it ran. */
function countingCatalog(base: ReadonlyMap<string, Op>, name: string) {
	const counter = { runs: 0 };
	const catalog = new Map(base);
	const op = base.get(name);
	if (op === undefined) throw new Error(`no op ${name}`);
	catalog.set(name, {
		...op,
		run: async (context, inputs) => {
			counter.runs += 1;
			return op.run(context, inputs);
		},
	});
	return { catalog, counter };
}

describe("the runner for fixed plans", () => {
	it("a step whose outputs are saved does not run its op again, and the weight is stored once", async () => {
		const { scratch, chat, deps, db } = setup();
		createTask(db, { id: "5", plan: {}, at: new Date(AT).toISOString() });
		const { catalog, counter } = countingCatalog(catalogOf(deps), "weight.store");
		const kind = planKind("weight", 1, weightPlan, catalog, stepsOf(deps));
		const context = { task: 5, input: WEIGHT_INPUT };
		expect(await kind.phases.store?.(context)).toEqual({ move: "next", to: "reply" });
		expect(await kind.phases.store?.(context)).toEqual({ move: "next", to: "reply" });
		expect(counter.runs).toBe(1);
		expect(db.prepare("SELECT count(*) AS n FROM weights").get()?.n).toBe(1);
		expect(db.prepare("SELECT count(*) AS n FROM step_results WHERE step_id = 'store'").get()?.n).toBe(1);
		expect(await kind.phases.reply?.(context)).toEqual({ move: "finish", result: "weight" });
		expect(chat.sent.map((item) => item.text)).toEqual(["Got it: 70.0 kg today"]);
		scratch.remove();
	});

	it("the trend plan runs its steps in order and finishes as the trend", async () => {
		const { scratch, deps } = setup();
		const kind = planKind("trend", 2, trendPlan, catalogOf(deps), stepsOf(deps));
		expect(kind.first).toBe("compute");
		expect(await kind.phases.compute?.({ task: 9, input: { chatId: 1, messageId: 2, text: "how?" } })).toEqual({ move: "next", to: "reply" });
		scratch.remove();
	});

	it("a plan with an error is refused when its kind is built, and names the error", () => {
		const { scratch, deps } = setup();
		const bad = { ...weightPlan, steps: [{ id: "store", where: "mac" as const, op: "food.log", inputs: {} }] };
		expect(() => planKind("weight", 1, bad, catalogOf(deps), stepsOf(deps))).toThrow(/food\.log, which is not in the catalog/);
		scratch.remove();
	});

	it("a step's position names its place in the plan and its label, else its op's label", () => {
		const { scratch, deps } = setup();
		const catalog = catalogOf(deps);
		expect(positionOf(weightPlan, catalog, "reply")).toEqual({ n: 2, total: 2, label: "telling you the weight" });
		expect(positionOf(weightPlan, catalog, "store")).toEqual({ n: 1, total: 2, label: "storing your weight" });
		expect(positionOf(weightPlan, catalog, "nope")).toBeUndefined();
		const plans = { weight: weightPlan };
		expect(positionOfKind(plans, catalog, "weight@1", "store")).toEqual({ n: 1, total: 2, label: "storing your weight" });
		expect(positionOfKind(plans, catalog, "reading@1", "read")).toBeUndefined();
		scratch.remove();
	});
});
