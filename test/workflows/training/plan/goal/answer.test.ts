import { describe, expect, it } from "vitest";
import { CONFIG } from "../../../../../src/config.ts";
import type { OpContext } from "../../../../../src/core/ops.ts";
import type { Effects } from "../../../../../src/core/effects.ts";
import type { Kind } from "../../../../../src/core/runtime/types.ts";
import { catalogOf } from "../../../../../src/workflows/core/catalog.ts";
import { answerOp } from "../../../../../src/workflows/training/plan/goal/answer.ts";
import type { GoalInput } from "../../../../../src/workflows/training/plan/goal/reader.ts";
import type { WorkflowDeps } from "../../../../../src/workflows/core/deps.ts";

const GOAL_KIND = { name: "goal", version: 1, first: "start", phases: {} } as unknown as Kind;
const SENT = "2026-12-15T08:00:00.000Z";

const input: GoalInput = { chatId: 1, messageId: 10, text: "5k in 1:45", message: "5k in 1:45", sentAt: SENT, rule: "command" };

/** Effects that record each call, so a test can read what the answer made. */
function recording() {
	const calls: Array<{ kind: string; args: unknown[] }> = [];
	const effects = {
		putFact: (...args: unknown[]) => calls.push({ kind: "putFact", args }),
		reply: async (...args: unknown[]) => {
			calls.push({ kind: "reply", args });
		},
		react: async (...args: unknown[]) => {
			calls.push({ kind: "react", args });
		},
		startTask: async (...args: unknown[]) => {
			calls.push({ kind: "startTask", args });
			return 1;
		},
	} as unknown as Effects;
	return { effects, calls };
}

/** Runs the answer op on a question's answer, with the pending value the act step held. */
async function answer(asked: unknown, pending: unknown, text: string | undefined, rule: GoalInput["rule"] = "command") {
	const { effects, calls } = recording();
	const context: OpContext = { task: 1, input: { ...input, rule }, step: "answer", effects, answer: text };
	const op = answerOp({ zone: "UTC", now: () => new Date(SENT) } as unknown as WorkflowDeps, () => GOAL_KIND);
	await op.run(context, { asked, ask: null, pending });
	return calls;
}

const asked = { question: "Is it 1 h 45 min or 1 min 45 s?" };
const timePending = { kind: "time", goal: { race: "5k", distanceKm: 5 }, options: [6300, 105] };
const surePending = { kind: "sure", goal: { race: "5k", distanceKm: 5 } };

describe("the answer to a goal question (ticket 18)", () => {
	it("no question, no answer: nothing happens", async () => {
		expect(await answer(null, timePending, "1 h 45 min")).toEqual([]);
	});

	it("no answer in time says so, and stores nothing", async () => {
		expect(await answer(asked, timePending, undefined)).toEqual([{ kind: "reply", args: [{ chatId: 1, messageId: 10 }, CONFIG.intake.expiredText] }]);
	});

	it("a time button stores the goal with that time, and says it", async () => {
		const calls = await answer(asked, timePending, "1 h 45 min");
		expect(calls[0]).toEqual({ kind: "putFact", args: ["profile.goal", JSON.stringify({ race: "5k", distanceKm: 5, seconds: 6300 })] });
		expect(calls[1]).toEqual({ kind: "reply", args: [{ chatId: 1, messageId: 10 }, "Your goal: 5k in 1:45:00."] });
		expect(calls[2]?.kind).toBe("react");
	});

	it("a Yes stores the sure goal; a No says nothing was changed", async () => {
		expect((await answer({ question: "Set?", time: false }, surePending, "Yes"))[0]?.kind).toBe("putFact");
		const no = await answer({ question: "Set?", time: false }, surePending, "no");
		expect(no).toEqual([{ kind: "reply", args: [{ chatId: 1, messageId: 10 }, CONFIG.training.texts.goalNothingText] }]);
	});

	it("any other text is a comment: a goal task starts again with it, as the comment and the question it is about", async () => {
		const calls = await answer(asked, timePending, "I meant 1:50", "command");
		expect(calls).toHaveLength(1);
		expect(calls[0]?.kind).toBe("startTask");
		const [kind, comment] = (calls[0]?.args ?? []) as [Kind, GoalInput];
		expect(kind).toBe(GOAL_KIND);
		expect(comment).toMatchObject({ text: "5k in 1:45\nI meant 1:50", rule: "comment", asked: asked.question });
	});

	it("a comment on a sure goal starts a goal task too, and a Yes with a different button label is not a time", async () => {
		const calls = await answer({ question: "Set?", time: false }, surePending, "maybe");
		expect(calls[0]?.kind).toBe("startTask");
	});

	it("the catalog's goal answer reads the goal kind it is given: none is built until the workflows build it", async () => {
		const op = catalogOf({ zone: "UTC", now: () => new Date(SENT) } as unknown as WorkflowDeps).get("goal.answer");
		const { effects } = recording();
		const context: OpContext = { task: 1, input, step: "answer", effects, answer: "maybe" };
		await expect(op?.run(context, { asked, ask: null, pending: timePending })).rejects.toThrow("the goal kind is not built yet");
	});
});

describe("the answer's edges", () => {
	it("an answer with spaces around it is the same button, and a time with double spaces in it still matches", async () => {
		const calls = await answer(asked, timePending, "  1 h   45 min ");
		expect(calls[0]?.kind).toBe("putFact");
		const sure = await answer({ question: "Set?" }, surePending, " yes ");
		expect(sure[0]?.kind).toBe("putFact");
	});

	it("a comment starts the goal task with the question and the link to the message it answers", async () => {
		const calls = await answer(asked, timePending, "I meant 1:50", "command");
		expect(calls[0]?.args[2]).toEqual({ message: { chatId: 1, messageId: 10 }, role: "ask", at: SENT });
	});
});
