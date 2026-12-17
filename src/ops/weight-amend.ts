/**
 * The weight amendment (ticket 43). A follow-up to a weight, such as "no, 72.0" or "that wasn't me", changes the weight it follows.
 * The four ops below run in the amend plan (plans/weight-amend.ts): find the current weight, read the change on the Mac, apply it
 * through the effects, and reply. A follow-up that is not a change to the weight is read as a new message.
 */
import { CONFIG } from "../config.ts";
import { buildContext } from "../context/builder.ts";
import type { Op, OpContext } from "../core/ops.ts";
import type { Kind } from "../core/runtime/types.ts";
import { checkChange, type Change } from "../intake/change.ts";
import { CHANGE, type ModelChange } from "../intake/change-schema.ts";
import { readingInput } from "../intake/reading-input.ts";
import { localStep, type WorkflowDeps } from "../workflows/deps.ts";
import { fill, formatKg } from "../workflows/text.ts";
import { dayWord } from "../core/day.ts";
import { removedBy, weightRowOf } from "../store/weights.ts";
import { stepOutputs } from "../store/step-results.ts";
import { CHANGE_GOAL, CHANGE_RULES, GONE_NEEDS } from "./weight-amend-prompts.ts";

/** The current weight of a chain: the row of `task`, followed to the task that replaced it. Undefined when the weight was removed. */
export interface Current {
	kg: number;
	at: string;
	rowTask: string;
}

/**
 * The current weight from a task. A row nobody superseded is current. A row a task superseded is followed to that task. A task with
 * no row was either a removal (undefined), or a change that wrote nothing: then the chain is what that task found when it ran.
 */
export function currentOf(deps: WorkflowDeps, task: string): Current | undefined {
	const seen = new Set<string>();
	let at = task;
	// A chain only points to newer tasks, so it ends. The set is a guard against a broken store, which would loop.
	while (!seen.has(at)) {
		seen.add(at);
		const row = weightRowOf(deps.db, at);
		if (row !== undefined) {
			if (row.supersededBy === undefined) return { kg: row.kg, at: row.at, rowTask: at };
			at = row.supersededBy;
			continue;
		}
		if (removedBy(deps.db, at)) return undefined;
		const found: Record<string, unknown> | undefined = stepOutputs(deps.db, at).find;
		if (typeof found?.rowTask !== "string" || found.rowTask === "none") return undefined;
		at = found.rowTask;
	}
	return undefined;
}

function op(fields: Omit<Op, "effects"> & { effects?: readonly string[] }): Op {
	return { effects: [], ...fields };
}

/** The weight the follow-up follows, as it is now. "none" when it was removed already. */
function find(deps: WorkflowDeps): Op {
	return op({
		name: "weight.find",
		label: "finding your weight",
		where: "mac",
		inputs: { amends: "public" },
		outputs: { kg: "private", measuredAt: "private", rowTask: "public" },
		run: async (_context, inputs) => {
			const current = currentOf(deps, String(inputs.amends));
			return current === undefined
				? { kg: "none", measuredAt: "none", rowTask: "none" }
				: { kg: current.kg, measuredAt: current.at, rowTask: current.rowTask };
		},
	});
}

/** Writes the checked change to the log, by its code only: `change.replace`, `change.remove`, or `change.none.<why>`. */
function logChange(deps: WorkflowDeps, task: string, change: Change): Change {
	const code = change.change === "none" ? `change.none.${change.why}` : `change.${change.change}`;
	deps.log.write({ level: "info", component: "intake", task, code });
	return change;
}

/**
 * The change the follow-up makes, read by the local model and checked by code. A follow-up to a weight removed already is read by the
 * model only when it is a reply: otherwise it is a new message, and the model is not asked (ticket 43, bug 2).
 */
function readChange(deps: WorkflowDeps): Op {
	return op({
		name: "weight.read-change",
		label: "reading your change",
		where: "mac",
		inputs: { text: "private", kg: "private", rule: "public" },
		outputs: { change: "private", kg: "private" },
		run: async (context, inputs) => {
			const gone = inputs.kg === "none";
			if (gone && inputs.rule !== "reply") {
				logChange(deps, String(context.task), { change: "none", why: "gone_not_reply" });
				return { change: "none", kg: "none" };
			}
			const needs = gone ? GONE_NEEDS : `The weight now is ${formatKg(Number(inputs.kg))} kg.`;
			const built = buildContext({
				moment: "start",
				rules: CHANGE_RULES,
				tools: "No tools.",
				needs,
				lessons: [],
				message: String(inputs.text),
				goal: CHANGE_GOAL,
			});
			const model = (await localStep(deps, context.task, context.step, built, CHANGE)) as ModelChange | undefined;
			const checked = logChange(deps, String(context.task), checkChange(model, String(inputs.text), inputs.rule === "reply", gone ? undefined : Number(inputs.kg)));
			return checked.change === "replace" ? { change: "replace", kg: checked.kg } : { change: checked.change, kg: "none" };
		},
	});
}

/**
 * Writes the change through the effects: a replacement, a removal, or nothing. Nothing is written when the weight is gone already, so a
 * replacement cannot bring it back as a new row.
 */
function apply(): Op {
	return op({
		name: "weight.apply",
		label: "saving the change",
		where: "mac",
		inputs: { rowTask: "public", measuredAt: "private", change: "private", kg: "private" },
		outputs: {},
		effects: ["supersedeWeight"],
		run: async (context: OpContext, inputs) => {
			if (inputs.change === "none" || inputs.rowTask === "none") return {};
			const replacement = inputs.change === "replace" ? { kg: Number(inputs.kg), at: String(inputs.measuredAt) } : undefined;
			context.effects.supersedeWeight(String(inputs.rowTask), replacement);
			return {};
		},
	});
}

/**
 * Replies to the follow-up with the change. A change that is none is read as a new message, and so is a new number for a weight
 * removed already: it is a new weight. A removal of a weight removed already says so. Otherwise the reply says the change (ticket 43).
 */
function amendReply(deps: WorkflowDeps, reading: () => Kind): Op {
	return op({
		name: "weight.amend-reply",
		label: "telling you the change",
		where: "mac",
		inputs: { change: "private", kg: "private", measuredAt: "private", current: "private" },
		outputs: {},
		effects: ["reply", "react", "startTask"],
		run: async (context, inputs) => {
			const input = context.input as { chatId: number; messageId: number; text: string; sentAt: string };
			const message = { chatId: input.chatId, messageId: input.messageId };
			const gone = inputs.current === "none";
			// A new number for a weight removed already is a new weight, so it is read as a new message, as a non-change is.
			if (inputs.change === "none" || (gone && inputs.change === "replace")) {
				await context.effects.startTask(reading(), readingInput(message, input.text, input.sentAt, { rule: "read" }), {
					message,
					role: "ask",
					at: input.sentAt,
				});
				return {};
			}
			if (gone) {
				await context.effects.reply(message, CONFIG.weight.goneText);
				await context.effects.react(message, CONFIG.telegram.reactions.success);
				return {};
			}
			const day = dayWord(String(inputs.measuredAt), deps.now(), deps.zone);
			const line = inputs.change === "replace" ? fill(CONFIG.weight.changedLine, { kg: formatKg(Number(inputs.kg)), day }) : fill(CONFIG.weight.removedLine, { day });
			await context.effects.reply(message, line);
			await context.effects.react(message, CONFIG.telegram.reactions.success);
			return {};
		},
	});
}

/** The four ops of the weight amendment. `reading` gives the reading kind, which a follow-up that is not a change starts. */
export function weightAmendOps(deps: WorkflowDeps, reading: () => Kind): Op[] {
	return [find(deps), readChange(deps), apply(), amendReply(deps, reading)];
}
