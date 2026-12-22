import { describe, expect, it } from "vitest";
import { checkPlan, type Plan, resolveInputs, splitRef } from "../../src/core/plan.ts";
import { catalogOf } from "../../src/workflows/core/catalog.ts";
import { trendPlan } from "../../src/workflows/weight/trend-workflow.ts";
import { weightPlan } from "../../src/workflows/weight/workflow-v1.ts";
import { fakeLog, testDatabase } from "../channels/telegram/fakes.ts";

const catalog = () => {
	const scratch = testDatabase();
	const ops = catalogOf({
		db: scratch.db,
		log: fakeLog(),
		gateway: () => {
			throw new Error("no model in these tests");
		},
		now: () => new Date(0),
		ports: {},
		runtime: () => {
			throw new Error("no runtime in these tests");
		},
	});
	scratch.remove();
	return ops;
};

/** A plan of one step, for the checks to refuse or accept. */
function planWith(steps: Plan["steps"], inputLabels: Plan["inputLabels"] = { value: "private", chatId: "public" }): Plan {
	return { goal: "test", inputLabels, steps };
}

describe("checking a plan before it runs", () => {
	it("accepts the two fixed plans", () => {
		expect(checkPlan(weightPlan, catalog())).toEqual([]);
		expect(checkPlan(trendPlan, catalog())).toEqual([]);
	});

	it("refuses an op that is not in the catalog", () => {
		const errors = checkPlan(planWith([{ id: "a", where: "mac", op: "food.log", inputs: {} }]), catalog());
		expect(errors).toEqual(["step a names op food.log, which is not in the catalog"]);
	});

	it("refuses a step that runs where its op does not", () => {
		const errors = checkPlan(planWith([{ id: "a", where: "claude", op: "trend.compute", inputs: {} }]), catalog());
		expect(errors).toEqual(["step a runs on claude, but op trend.compute runs on mac"]);
	});

	it("refuses a Claude step that gets a private plan input", () => {
		const errors = checkPlan(
			planWith([{ id: "a", where: "claude", op: "trend.reply", inputs: { facts: "input.value" } }]),
			catalog(),
		);
		expect(errors.some((line) => line.includes("is a Claude step") && line.includes("is private"))).toBe(true);
	});

	it("refuses a Claude step that gets a private output of an earlier step", () => {
		const claudeReply = { id: "reply", where: "claude" as const, op: "weight.reply", inputs: { kg: "store.kg" } };
		const plan = planWith([{ id: "store", where: "mac", op: "weight.store", inputs: { value: "input.value", unit: "input.unit" } }, claudeReply], {
			value: "public",
			unit: "public",
		});
		expect(checkPlan(plan, catalog()).some((line) => line.includes("is a Claude step"))).toBe(true);
	});

	it("refuses a reference to a step that is not earlier, and to an output the step does not give", () => {
		const later = planWith([{ id: "a", where: "mac", op: "weight.reply", inputs: { kg: "b.kg" } }, { id: "b", where: "mac", op: "weight.store", inputs: { value: "input.value", unit: "input.value" } }]);
		expect(checkPlan(later, catalog())).toContain("step a, input kg: b.kg refers to a step that is not earlier");
		const wrongField = planWith([
			{ id: "s", where: "mac", op: "weight.store", inputs: { value: "input.value", unit: "input.value" } },
			{ id: "r", where: "mac", op: "weight.reply", inputs: { kg: "s.nope" } },
		]);
		expect(checkPlan(wrongField, catalog())).toEqual(["step r, input kg: s.nope refers to an output that step s does not give"]);
	});

	it("refuses a plan input that the plan does not label, and two steps with one ID", () => {
		const errors = checkPlan(
			planWith([
				{ id: "a", where: "mac", op: "weight.store", inputs: { value: "input.missing", unit: "input.value" } },
				{ id: "a", where: "mac", op: "weight.store", inputs: { value: "input.value", unit: "input.value" } },
			]),
			catalog(),
		);
		expect(errors).toContain("step a, input value: input.missing is not a plan input");
		expect(errors).toContain("step a is named twice");
	});

	it("refuses a step that gives its op a missing or an extra input", () => {
		const errors = checkPlan(planWith([{ id: "a", where: "mac", op: "weight.store", inputs: { value: "input.value", amount: "input.value" } }]), catalog());
		expect(errors).toEqual(["step a gives op weight.store no input unit", "step a gives op weight.store an input amount it does not take"]);
	});

	it("resolves a step's inputs from the plan's input and from earlier outputs", () => {
		const step = { id: "reply", where: "mac" as const, op: "weight.reply", inputs: { kg: "store.kg", chat: "input.chatId" } };
		expect(resolveInputs(step, { chatId: 7 }, { store: { kg: "70.0" } })).toEqual({ kg: "70.0", chat: 7 });
	});

	it("splits a reference at its first dot, and a reference with no dot is all head", () => {
		expect(splitRef("store.kg")).toEqual({ head: "store", field: "kg" });
		expect(splitRef("input")).toEqual({ head: "input", field: "" });
		expect(splitRef(".kg")).toEqual({ head: "", field: "kg" });
	});

	it("reads nothing for a plan input that is missing, or an earlier step that has no outputs", () => {
		const step = { id: "reply", where: "mac" as const, op: "weight.reply", inputs: { chat: "input.chatId", kg: "store.kg" } };
		expect(resolveInputs(step, undefined, {})).toEqual({ chat: undefined, kg: undefined });
	});

	it("lets a Claude step take a public plan input", () => {
		const errors = checkPlan(planWith([{ id: "a", where: "claude", op: "trend.reply", inputs: { facts: "input.chatId" } }]), catalog());
		expect(errors.some((line) => line.includes("is private"))).toBe(false);
	});
});
