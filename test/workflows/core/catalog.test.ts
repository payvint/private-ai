/**
 * The op catalog (workflows/core/catalog.ts): every workflow's ops, by name, from the workflow list. An op that starts a kind reads
 * it by its label when it runs, since the kinds are built after the catalog.
 */
import { describe, expect, it } from "vitest";
import type { Effects } from "../../../src/core/effects.ts";
import type { Op, OpContext } from "../../../src/core/ops.ts";
import { catalogOf } from "../../../src/workflows/core/catalog.ts";
import type { WorkflowDeps } from "../../../src/workflows/core/deps.ts";
import type { WorkflowModule } from "../../../src/workflows/core/module.ts";
import { WORKFLOWS } from "../../../src/workflows/index.ts";

const deps = { zone: "UTC", now: () => new Date(0) } as unknown as WorkflowDeps;
const context: OpContext = { task: 1, input: {}, step: "start", effects: {} as Effects };

/** An op that asks for the kind of a label when it runs, as an op that starts a task does. */
const asks = (name: string, label: string, kindOf: (label: string) => unknown): Op => ({
	name,
	label: "asking for a kind",
	where: "mac",
	inputs: {},
	outputs: {},
	effects: [],
	run: async () => {
		kindOf(label);
		return {};
	},
});

const ASKING: WorkflowModule = {
	plans: [],
	ops: ({ kindOf }) => [asks("asks.reading", "reading@1", kindOf), asks("asks.note", "note@2", kindOf)],
};

describe("the op catalog", () => {
	it("holds every op of the workflow list by name, each workflow's in its order", () => {
		expect([...catalogOf(deps).keys()]).toEqual([
			"weight.store", "weight.reply", "trend.compute", "trend.reply",
			"weight.context", "weight.read", "weight.check", "weight.act", "weight.reader-reply", "weight.answer",
			"food.context", "food.read", "food.check", "food.match", "food.act", "food.reply", "food.answer",
			"training.context", "training.read", "training.check", "training.act", "training.reply", "training.answer", "training.evaluate",
			"goal.read", "goal.check", "goal.act", "goal.reply", "goal.answer", "training.brief", "fields.ask", "fields.answer",
		]);
		expect([...catalogOf(deps, undefined, WORKFLOWS).keys()]).toEqual([...catalogOf(deps).keys()]);
	});

	it("with no kind built, an op that asks for one throws, naming the kind it asked for", async () => {
		const catalog = catalogOf(deps, undefined, [ASKING]);
		await expect(catalog.get("asks.reading")?.run(context, {})).rejects.toThrow("the reading kind is not built yet (reading@1)");
		await expect(catalog.get("asks.note")?.run(context, {})).rejects.toThrow("the note kind is not built yet (note@2)");
	});

	it("an op asks the kinds it is given, by label, when it runs", async () => {
		const asked: string[] = [];
		const catalog = catalogOf(deps, (label) => {
			asked.push(label);
			return { name: "x", version: 1, first: "a", phases: {} };
		}, [ASKING]);
		expect(asked).toEqual([]);
		await catalog.get("asks.note")?.run(context, {});
		expect(asked).toEqual(["note@2"]);
	});

	it("two ops with one name throw, naming the op", () => {
		expect(() => catalogOf(deps, undefined, [...WORKFLOWS, ASKING, ASKING])).toThrow("two ops are named asks.reading");
	});
});
