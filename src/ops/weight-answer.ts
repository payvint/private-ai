/**
 * The answer step of the weight reader (ticket 50): when the reader asked you a question, your answer (a button's words, or what you
 * typed) is checked by code and acted on: a weight is saved, changed or removed, or nothing is. Then one reply says what happened. With
 * no question asked, it does nothing.
 */
import { CONFIG } from "../config.ts";
import type { Op, OpContext } from "../core/ops.ts";
import type { Kind } from "../core/runtime/types.ts";
import { type Ask, answerOf } from "../intake/weight-answer.ts";
import type { CheckFacts } from "../intake/weight-check.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import type { ReaderInput, Shown } from "./weight-reader.ts";
import { lineOf, writeAll } from "./weight-writes.ts";

/** The question the reply asked, as its output gives it: its text. */
type Asked = { question?: string };

/** Starts a new reader task on your comment: the task's words, with the comment as their last line, and the question it is about. */
async function startComment(context: OpContext, ask: Asked | null, kind: Kind): Promise<void> {
	const input = context.input as ReaderInput;
	const question = ask?.question;
	const comment: ReaderInput = {
		...input,
		text: `${input.text}\n${context.answer ?? ""}`,
		rule: "comment",
		...(question === undefined ? {} : { asked: question }),
	};
	await context.effects.startTask(kind, comment, { message: { chatId: input.chatId, messageId: input.messageId }, role: "ask", at: input.sentAt });
}

/**
 * The answer op: acts on your answer to the question the reply asked, and replies what happened. A comment (text that is no choice) is
 * read again: a new weight reader task starts with the comment as the last line of its words, and that task replies.
 */
export function weightAnswerOp(deps: WorkflowDeps, reader: () => Kind): Op {
	return {
		name: "weight.answer",
		label: "acting on your answer",
		where: "mac",
		inputs: { asked: "private", ask: "private", shown: "private", facts: "private" },
		outputs: { saved: "private" },
		effects: ["storeWeight", "supersedeWeight", "reply", "react", "startTask"],
		run: async (context: OpContext, inputs) => {
			const asked = inputs.asked as Ask | null;
			if (asked === null || asked === undefined) return { saved: [] };
			const facts = inputs.facts as CheckFacts;
			const shown = inputs.shown as Shown[];
			const input = context.input as ReaderInput;
			const message = { chatId: input.chatId, messageId: input.messageId };
			const checked = answerOf(asked, context.answer, facts.range);
			deps.log.write({ level: "info", component: "intake", task: String(context.task), code: `weight.answer.${checked.do === "none" ? checked.why : checked.do}` });
			if (checked.do === "none" && checked.why === "comment") {
				await startComment(context, inputs.ask as Asked | null, reader());
				return { saved: [] };
			}
			const saved = writeAll(deps, context.effects, input, [checked], shown);
			if (saved.length > 0) {
				await context.effects.reply(message, saved.map(lineOf).join("\n"));
				await context.effects.react(message, CONFIG.telegram.reactions.success);
				return { saved };
			}
			const text = checked.do === "none" && checked.why === "no_answer" ? CONFIG.intake.expiredText : CONFIG.weight.notLoggedText;
			await context.effects.reply(message, text);
			return { saved };
		},
	};
}
