/**
 * The goal plan's act and reply ops (ticket 18). The act stores a sure goal as your profile, and holds the one question an unsure goal
 * or a time with two readings asks. The reply says what was stored, asks the question, or says why nothing was set. Your goal is stored
 * through the effects, so a step that runs again stores it once.
 */
import { CONFIG } from "../config.ts";
import type { Op, OpContext } from "../core/ops.ts";
import { fill } from "../workflows/text.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import { type Goal, goalBody, goalLine } from "../intake/goal-format.ts";
import { durationText } from "../intake/goal-format.ts";
import type { GoalChecked } from "../intake/goal-check.ts";
import { GOAL_ID } from "../store/goal.ts";
import { briefFields } from "../store/brief-fields.ts";
import { describeFields } from "../intake/fields-set.ts";
import { currentGoal } from "../store/goal.ts";
import { op } from "./food-reader.ts";
import type { GoalInput } from "./goal-reader.ts";

const TEXTS = CONFIG.training.texts;
const MS_PER_MINUTE = 60_000;

/** The question a goal asks: its text and its two buttons. */
export interface GoalQuestion {
	text: string;
	choices: string[];
}

/** What the question holds for its answer: the goal to store, and for a time, its two readings in seconds. */
export type GoalPending = { kind: "sure"; goal: Goal } | { kind: "time"; goal: Goal; options: [number, number] };

/** The question an unsure goal asks (Yes or No), or a time with two readings asks (its two durations). */
function questionOf(checked: Extract<GoalChecked, { do: "ask" }>): GoalQuestion {
	if (checked.ask === "sure") {
		return { text: fill(TEXTS.goalSureText, { body: goalBody(checked.goal) }), choices: [CONFIG.weight.yesLabel, CONFIG.weight.noLabel] };
	}
	const [first, second] = checked.options.map(durationText);
	return { text: fill(TEXTS.goalTimeText, { first: first ?? "", second: second ?? "" }), choices: [first ?? "", second ?? ""] };
}

/** The pending value a question holds for its answer. */
function pendingOf(checked: Extract<GoalChecked, { do: "ask" }>): GoalPending {
	return checked.ask === "sure" ? { kind: "sure", goal: checked.goal } : { kind: "time", goal: checked.goal, options: checked.options };
}

/** The act op: stores a sure goal, and holds the question of an unsure one or a time with two readings. */
export function actOp(): Op {
	return op({
		name: "goal.act",
		label: "saving your goal",
		inputs: { checked: "private" },
		outputs: { written: "private", question: "private", pending: "private" },
		effects: ["putFact"],
		run: async (context, inputs) => {
			const checked = inputs.checked as GoalChecked;
			if (checked.do === "store") {
				context.effects.putFact(GOAL_ID, JSON.stringify(checked.goal));
				return { written: checked.goal, question: null, pending: null };
			}
			if (checked.do === "ask") return { written: null, question: questionOf(checked), pending: pendingOf(checked) };
			return { written: null, question: null, pending: null };
		},
	});
}

/** The reply op: your goal (or what it is set to, once stored), the question asked, or why nothing was set. */
export function replyOp(deps: WorkflowDeps): Op {
	return op({
		name: "goal.reply",
		label: "telling you your goal",
		inputs: { checked: "private", written: "private", question: "private" },
		outputs: { asked: "private", ask: "private" },
		effects: ["reply", "react"],
		run: async (context: OpContext, inputs) => {
			const input = context.input as GoalInput;
			const message = { chatId: input.chatId, messageId: input.messageId };
			const none = { asked: null, ask: null };
			const checked = inputs.checked as GoalChecked;
			const written = inputs.written as Goal | null;
			const question = inputs.question as GoalQuestion | null;
			if (checked.do === "show") {
				const goal = currentGoal(deps.db);
				const fields = briefFields(deps.db);
				const fieldsText = fields === undefined ? CONFIG.training.brief.texts.fieldsUnanswered : fill(CONFIG.training.brief.texts.fieldsStatus, { fields: describeFields(fields) });
				const goalText = goal === undefined ? TEXTS.goalNoneText : goalLine(goal, input.sentAt, deps.zone);
				await context.effects.reply(message, `${goalText}\n${fieldsText}`);
				return none;
			}
			if (question !== null) {
				if (input.rule === "comment") {
					await context.effects.reply(message, TEXTS.goalStillUnsureText);
					return none;
				}
				const deadline = deps.now().getTime() + CONFIG.intake.answerMinutes * MS_PER_MINUTE;
				return { asked: { question: question.text }, ask: { question: question.text, choices: question.choices, deadline } };
			}
			if (written !== null) {
				await context.effects.reply(message, goalLine(written, input.sentAt, deps.zone));
				await context.effects.react(message, CONFIG.telegram.reactions.success);
				return none;
			}
			const badDay = checked.do === "none" && checked.why === "bad_day";
			await context.effects.reply(message, badDay ? TEXTS.goalBadDayText : TEXTS.goalNotSetText);
			return none;
		},
	});
}
