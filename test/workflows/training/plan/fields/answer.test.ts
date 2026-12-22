import { describe, expect, it } from "vitest";
import { CONFIG } from "../../../../../src/config.ts";
import type { Effects } from "../../../../../src/core/effects.ts";
import type { OpContext } from "../../../../../src/core/ops.ts";
import { answerOp, decisionOf } from "../../../../../src/workflows/training/plan/fields/answer.ts";
import { allFields } from "../../../../../src/workflows/training/plan/fields/set.ts";
import type { FieldsInput } from "../../../../../src/workflows/training/plan/fields/set.ts";
import { BRIEF_FIELDS_ID } from "../../../../../src/store/brief-fields.ts";
import { fieldsLine } from "../../../../../src/workflows/training/plan/fields/set.ts";

const FIELDS = ["goal", "trend"];

describe("the fields answer: decisions, and what an answer that never came does", () => {
	it("an answer that came in time is acted on; one that did not stores nothing and says so", async () => {
		const calls: Array<{ kind: string; args: unknown[] }> = [];
		const effects = {
			putFact: (...args: unknown[]) => calls.push({ kind: "putFact", args }),
			reply: async (...args: unknown[]) => calls.push({ kind: "reply", args }),
			react: async (...args: unknown[]) => calls.push({ kind: "react", args }),
			startTask: async (...args: unknown[]) => calls.push({ kind: "startTask", args }),
		} as unknown as Effects;
		const input: FieldsInput = { chatId: 1, messageId: 10, text: "", message: "", sentAt: "2026-12-16T09:00:00.000Z", rule: "command", mode: "show", comments: 0 };
		const context = { task: 1, input, step: "answer", effects } as unknown as OpContext;
		const run = answerOp(() => ({ name: "fields", version: 1, first: "ask", phases: {} }));
		await run.run(context, { asked: { question: "x" }, pending: { mode: "show" } });
		expect(calls).toEqual([{ kind: "reply", args: [{ chatId: 1, messageId: 10 }, CONFIG.intake.expiredText] }]);
	});
});

describe("the fields decisions: each answer to each question", () => {
	it("Approve on the first question stores every field, and Change starts the fields from the first", () => {
		expect(decisionOf({ mode: "show" }, "Approve", FIELDS)).toEqual({ do: "store", list: FIELDS });
		expect(decisionOf({ mode: "show" }, "change", FIELDS)).toEqual({ do: "change", index: 0, answers: [] });
	});

	it("a Yes adds the field, a No leaves it out, and the last field stores the list", () => {
		expect(decisionOf({ mode: "change", index: 0, answers: [] }, "Yes", FIELDS)).toEqual({ do: "change", index: 1, answers: ["goal"] });
		expect(decisionOf({ mode: "change", index: 1, answers: ["goal"] }, "No", FIELDS)).toEqual({ do: "store", list: ["goal"] });
	});

	it("any other text on a field's question is a comment on it, from its first comment", () => {
		expect(decisionOf({ mode: "change", index: 0, answers: [] }, "hide it", FIELDS)).toEqual({ do: "comment", text: "hide it", comments: 1 });
	});

	it("Approve on the confirm question stores the proposed list, and a comment there counts on from the last one", () => {
		expect(decisionOf({ mode: "confirm", proposed: ["trend"], comments: 1 }, "approve", FIELDS)).toEqual({ do: "store", list: ["trend"] });
		expect(decisionOf({ mode: "confirm", proposed: ["trend"], comments: 1 }, "make it trend only", FIELDS)).toEqual({
			do: "comment",
			text: "make it trend only",
			comments: 2,
			proposed: ["trend"],
		});
	});
});

describe("the fields answer: what each decision writes, and the links of the tasks it starts", () => {
	const input: FieldsInput = { chatId: 1, messageId: 10, text: "", message: "", sentAt: "2026-12-16T09:00:00.000Z", rule: "command", mode: "show", comments: 0 };
	const kind = { name: "fields", version: 1, first: "ask", phases: {} };
	const recording = () => {
		const calls: Array<{ kind: string; args: unknown[] }> = [];
		const effects = {
			putFact: (...args: unknown[]) => calls.push({ kind: "putFact", args }),
			reply: async (...args: unknown[]) => calls.push({ kind: "reply", args }),
			react: async (...args: unknown[]) => calls.push({ kind: "react", args }),
			startTask: async (...args: unknown[]) => calls.push({ kind: "startTask", args }),
		} as unknown as Effects;
		return { calls, effects };
	};
	const answer = (pending: unknown, text: string | undefined, given: FieldsInput = input) => {
		const { calls, effects } = recording();
		const context = { task: 1, input: given, step: "answer", effects, ...(text === undefined ? {} : { answer: text }) } as unknown as OpContext;
		return { calls, run: () => answerOp(() => kind).run(context, { asked: { question: "q" }, pending }) };
	};

	it("the step is named and gives the effects it makes", () => {
		const found = answerOp(() => kind);
		expect(found.name).toBe("fields.answer");
		expect(found.label).toBe("acting on your answer");
		expect(found.effects).toEqual(["putFact", "reply", "react", "startTask"]);
		expect(found.inputs).toEqual({ asked: "private", pending: "private" });
	});

	it("Approve stores the list under the profile fact, says what Claude will see, and marks the reply done", async () => {
		const found = answer({ mode: "show" }, "Approve");
		await found.run();
		expect(found.calls).toEqual([
			{ kind: "putFact", args: [BRIEF_FIELDS_ID, JSON.stringify(allFields())] },
			{ kind: "reply", args: [{ chatId: 1, messageId: 10 }, fieldsLine(allFields())] },
			{ kind: "react", args: [{ chatId: 1, messageId: 10 }, CONFIG.telegram.reactions.success] },
		]);
	});

	it("a change starts the next question as a new task, linked to your message as the ask", async () => {
		const found = answer({ mode: "change", index: 0, answers: [] }, CONFIG.weight.yesLabel);
		await found.run();
		expect(found.calls).toEqual([
			{
				kind: "startTask",
				args: [
					kind,
					{ chatId: 1, messageId: 10, text: "", message: "", sentAt: input.sentAt, rule: "comment", comments: 0, mode: "change", index: 1, answers: [allFields()[0]] },
					{ message: { chatId: 1, messageId: 10 }, role: "ask", at: input.sentAt },
				],
			},
		]);
	});

	it("a comment starts a reading with its words, its count, and the proposal only when there is one", async () => {
		const plain = answer({ mode: "show" }, "trend off");
		await plain.run();
		expect(plain.calls[0]?.args[1]).toStrictEqual({ chatId: 1, messageId: 10, text: "trend off", message: "trend off", sentAt: input.sentAt, rule: "comment", comments: 1, mode: "comment" });
		const proposed = answer({ mode: "confirm", proposed: ["trend"], comments: 1 }, "again");
		await proposed.run();
		expect(proposed.calls[0]?.args[1]).toStrictEqual({ chatId: 1, messageId: 10, text: "again", message: "again", sentAt: input.sentAt, rule: "comment", comments: 2, mode: "comment", proposed: ["trend"] });
	});

	it("a Change on the confirm question starts the fields from the first, and Approve there stores the proposal", async () => {
		const change = answer({ mode: "confirm", proposed: ["trend"], comments: 1 }, "Change");
		await change.run();
		expect(change.calls[0]?.args[1]).toStrictEqual({ chatId: 1, messageId: 10, text: "", message: "", sentAt: input.sentAt, rule: "comment", comments: 0, mode: "change", index: 0, answers: [] });
		const approve = answer({ mode: "confirm", proposed: ["trend"], comments: 1 }, "Approve");
		await approve.run();
		expect(approve.calls).toEqual([
			{ kind: "putFact", args: [BRIEF_FIELDS_ID, JSON.stringify(["trend"])] },
			{ kind: "reply", args: [{ chatId: 1, messageId: 10 }, fieldsLine(["trend"])] },
			{ kind: "react", args: [{ chatId: 1, messageId: 10 }, CONFIG.telegram.reactions.success] },
		]);
	});

	it("no question asked means nothing to do, and an answer that never came stores nothing", async () => {
		const none = answer({ mode: "show" }, "Approve");
		const { calls, effects } = recording();
		await answerOp(() => kind).run({ task: 1, input, step: "answer", effects, answer: "Approve" } as unknown as OpContext, { asked: null, pending: null });
		expect(calls).toEqual([]);
		expect(none.calls).toEqual([]);
		const unasked = recording();
		await answerOp(() => kind).run({ task: 1, input, step: "answer", effects: unasked.effects, answer: "Approve" } as unknown as OpContext, { pending: { mode: "show" } });
		expect(unasked.calls).toEqual([]);
		const late = answer({ mode: "show" }, undefined);
		await late.run();
		expect(late.calls).toEqual([{ kind: "reply", args: [{ chatId: 1, messageId: 10 }, CONFIG.intake.expiredText] }]);
	});

	it("the words of a button match however they are written: case and spacing do not matter", () => {
		expect(decisionOf({ mode: "show" }, "  APPROVE  ", FIELDS)).toEqual({ do: "store", list: FIELDS });
		expect(decisionOf({ mode: "show" }, "Chang\tE", FIELDS)).toEqual({ do: "comment", text: "Chang\tE", comments: 1 });
		expect(decisionOf({ mode: "confirm", proposed: ["trend"], comments: 1 }, "change", FIELDS)).toEqual({ do: "change", index: 0, answers: [] });
	});
});
