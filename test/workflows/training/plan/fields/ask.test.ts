import { afterAll, describe, expect, it } from "vitest";
import { CONFIG } from "../../../../../src/config.ts";
import type { Effects } from "../../../../../src/core/effects.ts";
import type { OpContext } from "../../../../../src/core/ops.ts";
import { allFields, fieldQuestion, fieldsLine, type FieldsInput } from "../../../../../src/workflows/training/plan/fields/set.ts";
import { askOp } from "../../../../../src/workflows/training/plan/fields/ask.ts";
import { testDatabase } from "../../../../channels/telegram/fakes.ts";
import type { WorkflowDeps } from "../../../../../src/workflows/core/deps.ts";

const NOW = "2026-12-16T12:00:00.000Z";
const TEXTS = CONFIG.training.brief.texts;
const base: FieldsInput = { chatId: 1, messageId: 10, text: "", message: "", sentAt: NOW, rule: "command" };

describe("the fields ask step: the question each state asks, with its choices and deadline", () => {
	const scratch = testDatabase();
	afterAll(() => scratch.remove());
	const replies: Array<{ message: unknown; text: string }> = [];
	const effects = { reply: async (message: unknown, text: string) => void replies.push({ message, text }) } as unknown as Effects;
	const deps = { db: scratch.db, now: () => new Date(NOW), zone: undefined, log: { write: () => undefined } } as unknown as WorkflowDeps;
	const run = (input: FieldsInput) => askOp(deps).run({ task: 1, input, step: "ask", effects } as unknown as OpContext, {});
	const deadline = Date.parse(NOW) + CONFIG.intake.answerMinutes * 60_000;

	it("the step is named, takes no inputs, and may only reply", () => {
		const found = askOp(deps);
		expect(found.name).toBe("fields.ask");
		expect(found.label).toBe("asking which fields Claude may see");
		expect(found.inputs).toEqual({});
		expect(found.outputs).toEqual({ asked: "private", ask: "private", pending: "private" });
		expect(found.effects).toEqual(["reply"]);
		expect(found.where).toBe("mac");
	});

	it("the first question lists every field, with Approve and Change, and its deadline", async () => {
		const out = await run({ ...base, mode: "show", comments: 0 });
		expect(out).toEqual({
			asked: { question: fieldsLine(allFields()) },
			ask: { question: fieldsLine(allFields()), choices: [TEXTS.fieldsApprove, TEXTS.fieldsChange], deadline },
			pending: { mode: "show" },
		});
	});

	it("a question with no mode is the first question", async () => {
		expect((await run(base)).pending).toEqual({ mode: "show" });
	});

	it("a change asks the field at its index, with Yes and No, and carries the answers so far", async () => {
		const out = await run({ ...base, mode: "change", index: 2, answers: ["goal"] });
		expect(out).toEqual({
			asked: { question: fieldQuestion(allFields()[2] ?? "") },
			ask: { question: fieldQuestion(allFields()[2] ?? ""), choices: [CONFIG.weight.yesLabel, CONFIG.weight.noLabel], deadline },
			pending: { mode: "change", index: 2, answers: ["goal"] },
		});
	});

	it("a comment past the limit asks nothing, and says so", async () => {
		replies.length = 0;
		const out = await run({ ...base, mode: "comment", text: "another", comments: CONFIG.training.brief.commentLimit, rule: "comment" });
		expect(out).toEqual({ asked: null, ask: null, pending: null });
		expect(replies).toEqual([{ message: { chatId: 1, messageId: 10 }, text: TEXTS.fieldsNothing }]);
	});
});
