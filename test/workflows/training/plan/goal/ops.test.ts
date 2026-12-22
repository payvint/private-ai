import { describe, expect, it } from "vitest";
import type { Effects } from "../../../../../src/core/effects.ts";
import type { OpContext } from "../../../../../src/core/ops.ts";
import { catalogOf } from "../../../../../src/workflows/core/catalog.ts";
import type { WorkflowDeps } from "../../../../../src/workflows/core/deps.ts";

const SENT = "2026-12-15T08:00:00.000Z";

/** The catalog's ops of the goal plan and the training evaluation, with no model and no database: a call that needs either fails. */
const ops = catalogOf({ zone: "UTC", now: () => new Date(SENT), log: { write: () => undefined } } as unknown as WorkflowDeps);
const op = (name: string) => {
	const found = ops.get(name);
	if (found === undefined) throw new Error(`no op ${name}`);
	return found;
};
const context = (input: unknown = {}): OpContext => ({ task: 1, input, step: "step", effects: {} as Effects }) as unknown as OpContext;

describe("the goal and evaluation ops: each names its label, runs on the Mac, and keeps every input and output private", () => {
	for (const name of ["goal.read", "goal.check", "goal.act", "goal.reply", "goal.answer", "training.evaluate"]) {
		it(`${name} is private throughout, and says what it is doing`, () => {
			const found = op(name);
			expect(found.label.length).toBeGreaterThan(0);
			expect(found.where).toBe("mac");
			expect(Object.values(found.inputs).every((label) => label === "private")).toBe(true);
			expect(Object.values(found.outputs).every((label) => label === "private")).toBe(true);
		});
	}

	it("the ops that write name the effects they make, and the ones that read name none", () => {
		expect(op("goal.act").effects).toEqual(["putFact"]);
		expect(op("goal.reply").effects).toEqual(["reply", "react"]);
		expect(op("goal.answer").effects).toEqual(["putFact", "reply", "react", "startTask"]);
		expect(op("goal.read").effects).toEqual([]);
		expect(op("goal.check").effects).toEqual([]);
		expect(op("training.evaluate").effects).toEqual([]);
	});
});

describe("the goal read and check, without a model", () => {
	it("no words make no model call, and the check shows your goal", async () => {
		const reading = await op("goal.read").run(context(), { text: "   ", message: "   " });
		expect(reading).toEqual({ reading: { ok: true, fields: null } });
		expect(await op("goal.check").run(context({ sentAt: SENT }), { reading: reading.reading, text: "", sentAt: SENT })).toEqual({ checked: { do: "show" } });
	});

	it("a read the model gave no answer to is none: no_reading", async () => {
		const checked = await op("goal.check").run(context(), { reading: { ok: false, fields: null }, text: "10k", sentAt: SENT });
		expect(checked).toEqual({ checked: { do: "none", why: "no_reading" } });
	});
});
