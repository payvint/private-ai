/**
 * The reply of the training reader (ticket 17, round B): one reply for the writes, a line for each training (its text from
 * training/format), or the one question the answer step will act on (with Yes and No, or the two units); or what was not logged. The
 * texts come from config.json. A message with no reading of its own is read again as a read, as food's is.
 */
import { CONFIG } from "../config.ts";
import { dayText } from "../core/past-day.ts";
import { localDay } from "../core/day.ts";
import type { Kind } from "../core/runtime/types.ts";
import type { Op, OpContext } from "../core/ops.ts";
import type { TrainingChecked } from "../intake/training-check.ts";
import { trainingText } from "../intake/training-format.ts";
import type { Training } from "../store/trainings.ts";
import { readingInput } from "../intake/reading-input.ts";
import type { TrainingQuestion } from "../intake/training-build.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import { replyFor } from "../workflows/reply.ts";
import { fill } from "../workflows/text.ts";
import type { TrainingInput } from "./training-context.ts";
import { op } from "./food-reader.ts";
import type { Written } from "./training-act.ts";
import type { Evaluated } from "./training-evaluate.ts";

const MS_PER_MINUTE = 60_000;
const TEXTS = CONFIG.training.texts;

/** The day of a time as the lines name it, such as "yesterday" or "on Monday", in the middle of a sentence. */
function dayOfTime(deps: WorkflowDeps, at: string): string {
	const day = localDay(at, deps.zone);
	const today = localDay(deps.now().toISOString(), deps.zone);
	return dayText(day, today, CONFIG.time.locale);
}

/** The line for one write: the training as the format gives it, or what changed or was removed. */
export function lineOf(deps: WorkflowDeps, written: Written): string {
	if (written.kind === "log") return trainingText(written.training);
	const day = dayOfTime(deps, written.at);
	return fill(written.kind === "updated" ? TEXTS.updatedLine : TEXTS.removedLine, { day });
}

/** The training's words as a question names it: its reply line without "Logged: " and the full stop. */
function bodyOf(training: Training): string {
	return trainingText(training).replace(/^Logged: /u, "").replace(/\.$/u, "");
}

/** The question as the reply asks it. */
export function questionText(deps: WorkflowDeps, question: TrainingQuestion): string {
	if (question.kind === "unit") return fill(TEXTS.unitLine, { amount: String(question.amount) });
	const write = question.write;
	if (write.do === "store") return fill(TEXTS.confirmLine, { training: bodyOf(write.training) });
	const day = dayOfTime(deps, write.at);
	return fill(write.do === "change" ? TEXTS.changeConfirmLine : TEXTS.removeConfirmLine, { day });
}

/** The two buttons a question offers: Yes and No, or the two units. */
export function choicesOf(question: TrainingQuestion): string[] {
	return question.kind === "unit" ? [TEXTS.unitKm, TEXTS.unitMin] : [CONFIG.weight.yesLabel, CONFIG.weight.noLabel];
}

/** The model's evaluation of each logged training, from its facts (replyFor checks every number). A training with no facts has none. */
async function evaluationsOf(deps: WorkflowDeps, context: OpContext, input: TrainingInput, evaluated: Evaluated[]): Promise<string[]> {
	const texts: string[] = [];
	for (const item of evaluated) {
		if (item.facts.length === 0) continue;
		texts.push(await replyFor(deps, { task: context.task, workflow: "training", chatId: input.chatId, messageId: input.messageId, facts: item.facts, brief: item.brief }));
	}
	return texts;
}

/** The reply op: the writes said, or the question asked (not for a comment), or what was not logged. */
export function replyOp(deps: WorkflowDeps, reading: () => Kind): Op {
	return op({
		name: "training.reply",
		label: "telling you what changed",
		inputs: { written: "private", question: "private", extra: "private", checked: "private", evaluated: "private" },
		outputs: { asked: "private", ask: "private" },
		effects: ["reply", "react", "startTask"],
		run: async (context: OpContext, inputs) => {
			const input = context.input as TrainingInput;
			const message = { chatId: input.chatId, messageId: input.messageId };
			const none = { asked: null, ask: null };
			const written = inputs.written as Written[];
			const extra = inputs.extra === true ? [TEXTS.extraText] : [];
			const question = inputs.question as TrainingQuestion | null;
			if (question !== null) {
				if (input.rule === "comment") {
					await context.effects.reply(message, TEXTS.stillUnsureText);
					return none;
				}
				const lines = [...written.map((item) => lineOf(deps, item)), ...extra, questionText(deps, question)];
				const text = lines.join("\n");
				const deadline = deps.now().getTime() + CONFIG.intake.answerMinutes * MS_PER_MINUTE;
				return { asked: { question: text, unit: question.kind === "unit" }, ask: { question: text, choices: choicesOf(question), deadline } };
			}
			if (written.length === 0) {
				const checked = (inputs.checked ?? []) as TrainingChecked[];
				if (input.rule === "reply" && checked.every((item) => item.do === "none")) {
					await context.effects.startTask(reading(), readingInput(message, input.message, input.sentAt, { rule: "read" }), { message, role: "ask", at: input.sentAt });
					return none;
				}
				await context.effects.reply(message, [TEXTS.nothingText, ...extra].join("\n"));
				return none;
			}
			const evaluations = await evaluationsOf(deps, context, input, (inputs.evaluated ?? []) as Evaluated[]);
			await context.effects.reply(message, [...written.map((item) => lineOf(deps, item)), ...evaluations, ...extra].join("\n"));
			await context.effects.react(message, CONFIG.telegram.reactions.success);
			return none;
		},
	});
}
