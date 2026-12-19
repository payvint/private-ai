/**
 * The reply of the food reader (ticket 16, round 2a): one reply for the writes, with the meal line, a line per item, and the day's
 * total; or the question the answer step will act on (with Yes and No); or what was not logged. The texts come from config.json.
 */
import { CONFIG } from "../config.ts";
import { dayText, instantAt } from "../core/past-day.ts";
import { localDay } from "../core/day.ts";
import type { Kind } from "../core/runtime/types.ts";
import type { Op, OpContext } from "../core/ops.ts";
import type { FoodChecked } from "../intake/food-check.ts";
import { readingInput } from "../intake/reading-input.ts";
import { mealTotal, roundGrams, roundKcal } from "../intake/food-sum.ts";
import type { Question } from "../intake/food-build.ts";
import type { MealItem } from "../store/meals.ts";
import { mealsSince } from "../store/meals.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import { fill } from "../workflows/text.ts";
import type { FoodInput } from "./food-reader.ts";
import { op } from "./food-reader.ts";
import type { Written } from "./food-writes.ts";

const MS_PER_MINUTE = 60_000;

/** The day as the lines say it: capitalised, as in the day line ("Today", "Yesterday", "On Monday"). */
function capitalised(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The kilocalories and protein of a meal, rounded as the lines show them. */
function mealLine(items: readonly MealItem[]): string {
	const total = mealTotal(items);
	return fill(CONFIG.food.mealLine, {
		kcal: roundKcal(total.kcal),
		low: roundKcal(total.low),
		high: roundKcal(total.high),
		protein: roundGrams(total.protein),
	});
}

/** One item's line: its words, its grams and its food's name. */
function itemLine(item: MealItem): string {
	return fill(CONFIG.food.itemLine, { words: item.words, grams: roundGrams(item.grams), name: item.name });
}

/** The day's total: every current meal eaten that local day, as the day line shows it. */
function dayLine(deps: WorkflowDeps, day: string, today: string): string {
	const meals = mealsSince(deps.db, instantAt(day, "00:00", deps.zone)).filter((meal) => localDay(meal.at, deps.zone) === day);
	const totals = meals.map((meal) => mealTotal(meal.items));
	const kcal = totals.reduce((sum, total) => sum + total.kcal, 0);
	const protein = totals.reduce((sum, total) => sum + total.protein, 0);
	const label = capitalised(dayText(day, today, CONFIG.time.locale));
	return fill(CONFIG.food.dayLine, { day: label, kcal: roundKcal(kcal), protein: roundGrams(protein) });
}

/** The first lines of one write: what changed to the meal (an update, a removed item, or a removed meal). */
function headOf(written: Written, words: string): string[] {
	if (written.kind === "updated") return [fill(CONFIG.food.updatedLine, { day: words })];
	if (written.kind === "removedMeal") return [fill(CONFIG.food.removedLine, { day: words })];
	if (written.kind === "removedItem") return [fill(CONFIG.food.removedItemLine, { words: written.removed.join(", "), day: words })];
	return [];
}

/** The meal line and the item lines of one write: the logged items, or the changed ones, and nothing when the meal is gone. */
function bodyOf(written: Written): string[] {
	const meal = written.items.length > 0 ? [mealLine(written.items)] : [];
	const items = written.kind === "log" ? written.items : written.changed;
	return [...meal, ...items.map(itemLine)];
}

/** The lines of one write: what changed, the meal, its items, the day's total, and a note on items without calories. */
function blockOf(deps: WorkflowDeps, written: Written): string[] {
	const day = localDay(written.at, deps.zone);
	const today = localDay(deps.now().toISOString(), deps.zone);
	const words = dayText(day, today, CONFIG.time.locale);
	const missing = written.items.filter((item) => item.kcal === null).length;
	return [
		...headOf(written, words),
		...bodyOf(written),
		dayLine(deps, day, today),
		...(missing > 0 ? [fill(CONFIG.food.missingLine, { count: missing })] : []),
	];
}

/** The reply for the writes: one block for each write, as the lines are said. */
export function replyLines(deps: WorkflowDeps, written: readonly Written[]): string {
	return written.flatMap((write) => blockOf(deps, write)).join("\n");
}

/** The question as the reply asks it: a day, a confirmation of the items, or the items not found. */
export function questionText(question: Question): string {
	if (question.kind === "day") return fill(CONFIG.food.askDayText, { words: question.words });
	if (question.kind === "confirm") return fill(CONFIG.food.askConfirmText, { items: question.items.join(", ") });
	return fill(CONFIG.food.askNotFoundText, { missing: question.missing.join(", ") });
}

/** The reply op: a question (when one is needed, and it is not a comment), or the writes said, or what was not logged. */
export function replyOp(deps: WorkflowDeps, reading: () => Kind): Op {
	return op({
		name: "food.reply",
		label: "telling you what changed",
		inputs: { written: "private", question: "private", notFound: "private", allNotFound: "private", noDatabase: "private", checked: "private" },
		outputs: { asked: "private", ask: "private" },
		effects: ["reply", "react", "startTask"],
		run: async (context: OpContext, inputs) => {
			const input = context.input as FoodInput;
			const message = { chatId: input.chatId, messageId: input.messageId };
			const none = { asked: null, ask: null };
			if (inputs.noDatabase === true) {
				await context.effects.reply(message, CONFIG.food.noDatabaseText);
				return none;
			}
			const question = inputs.question as Question | null;
			if (question !== null) {
				if (input.rule === "comment") {
					await context.effects.reply(message, CONFIG.food.stillUnsureText);
					return none;
				}
				const text = questionText(question);
				const deadline = deps.now().getTime() + CONFIG.intake.answerMinutes * MS_PER_MINUTE;
				return { asked: { question: text }, ask: { question: text, choices: [CONFIG.weight.yesLabel, CONFIG.weight.noLabel], deadline } };
			}
			const written = inputs.written as Written[];
			if (written.length === 0) {
				const checked = (inputs.checked ?? []) as FoodChecked[];
				if (input.rule === "reply" && checked.every((item) => item.do === "none")) {
					await context.effects.startTask(reading(), readingInput(message, input.message, input.sentAt, { rule: "read" }), { message, role: "ask", at: input.sentAt });
					return none;
				}
				const missing = (inputs.notFound as string[]).join(", ");
				await context.effects.reply(message, inputs.allNotFound === true ? fill(CONFIG.food.notFoundText, { missing }) : CONFIG.food.notLoggedText);
				return none;
			}
			await context.effects.reply(message, replyLines(deps, written));
			await context.effects.react(message, CONFIG.telegram.reactions.success);
			return none;
		},
	});
}
