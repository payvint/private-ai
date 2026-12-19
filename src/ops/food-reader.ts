/**
 * The food reader's first three ops (ticket 16, round 2a): the context (the current meals, numbered, and the message's hints), the
 * read (one local model call with FOOD_ACTIONS), and the check (code's check of each action). The meals the model sees are the ones
 * the context numbers; a meal or item number that code did not show is none.
 */
import { CONFIG } from "../config.ts";
import { buildContext } from "../context/builder.ts";
import { dayWord } from "../core/day.ts";
import type { Op, OpContext } from "../core/ops.ts";
import { checkFoodActions, type FoodChecked, type FoodFacts, type ShownMeal } from "../intake/food-check.ts";
import { FOOD_ACTIONS, type FoodModelActions } from "../intake/food-schema.ts";
import { type Hint, foodHints } from "../intake/food-hints.ts";
import type { FullMeal } from "../intake/food-build.ts";
import { ageText, historyLines, recentHistory } from "../store/history.ts";
import { currentMeals, type CurrentMeal } from "../store/meals.ts";
import { tasksOfMessage } from "../store/origins.ts";
import { kindOfTask } from "../store/tasks.ts";
import { localStep, type WorkflowDeps } from "../workflows/deps.ts";
import { FOOD_GOAL, FOOD_RULES } from "./food-prompts.ts";

/** The input the plan `food@1` starts with: the words, the message, when it was sent, and the question it asks (when a comment). */
export interface FoodInput {
	chatId: number;
	messageId: number;
	text: string;
	message: string;
	sentAt: string;
	replyTo?: number;
	rule: "command" | "reply" | "read" | "comment";
	/** The question the assistant asked, when your comment on it is this message. */
	asked?: string;
}

/** The header of the hints block, which the context has only when there are amounts in the words. */
export const FOOD_HINTS_HEADER = "Code's notes on the amounts in the words:";

/** The clock of a time in the zone, as the meals are shown: hours and minutes. */
function clockOf(iso: string, zone: string | undefined): string {
	return new Intl.DateTimeFormat(CONFIG.time.locale, { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}

/** The meal lines the model reads: its number, its day and time, its age, and its items with their grams. */
function mealLines(meals: readonly CurrentMeal[], replied: string | undefined, deps: WorkflowDeps): string[] {
	const now = deps.now();
	return meals.flatMap((meal, index) => {
		const you = meal.task === replied ? " (replied to)" : "";
		const head = `#${index + 1} ${dayWord(meal.at, now, deps.zone)} ${clockOf(meal.at, deps.zone)} (${ageText(now.getTime() - Date.parse(meal.at))})${you}`;
		const items = meal.items.map((item, at) => `   item ${at + 1}: ${item.words}, ${Math.round(item.grams)} g`);
		return [head, ...items];
	});
}

/** The meals as the checks read them, by number: the task, its time, and each item's food, grams and words. */
function factsMealsOf(meals: readonly CurrentMeal[]): Record<number, ShownMeal> {
	return Object.fromEntries(
		meals.map((meal, index) => [
			index + 1,
			{ task: meal.task, at: meal.at, items: Object.fromEntries(meal.items.map((item, at) => [at + 1, { foodId: item.foodId, grams: item.grams, words: item.words }])) },
		]),
	);
}

/** The meals as the writes read them: the full items, by number, so an edit needs no read of the store. */
function fullMealsOf(meals: readonly CurrentMeal[]): Record<number, FullMeal> {
	return Object.fromEntries(
		meals.map((meal, index) => [index + 1, { task: meal.task, at: meal.at, items: Object.fromEntries(meal.items.map((item, at) => [at + 1, item])) }]),
	);
}

/** The first replied meal's task, when the message replies to a food task the list still shows. */
function repliedTask(deps: WorkflowDeps, input: FoodInput): string | undefined {
	if (input.replyTo === undefined) return undefined;
	return tasksOfMessage(deps.db, input.chatId, input.replyTo).find((task) => kindOfTask(deps.db, task) === "food@1");
}

/** One line per code's hint: an amount and its unit, from the words it was read from. */
function hintLines(hints: readonly Hint[]): string {
	const lines = hints.map((hint) => `- ${hint.amount} ${hint.unit} (from "${hint.text}")`);
	return [FOOD_HINTS_HEADER, ...lines].join("\n");
}

/** Lower-cased, whitespace collapsed: two texts that differ only so are the same words. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The whole context of one message: the meals, the hints, the chat, the question, and the facts the checks use. */
function contextOp(deps: WorkflowDeps): Op {
	return op({
		name: "food.context",
		label: "reading your recent meals",
		where: "mac",
		inputs: { text: "private" },
		outputs: { needs: "private", facts: "private", shown: "private" },
		run: async (context: OpContext) => {
			const input = context.input as FoodInput;
			const now = deps.now();
			const meals = currentMeals(deps.db, CONFIG.food.reader.meals);
			const replied = repliedTask(deps, input);
			const hints = foodHints(input.text);
			const whole = normal(input.message) === normal(input.text) ? [] : [["The whole message, for context only:", input.message].join("\n")];
			const history = historyLines(recentHistory(deps.db, input.chatId, { before: input.messageId, now }), now);
			const mealText = meals.length === 0 ? ["The person has no meal logged yet."] : mealLines(meals, replied, deps);
			const needs = [
				["The person's current meals, newest first:", ...mealText].join("\n"),
				replied === undefined ? "The words are not a reply to a meal." : "The person replied to a meal in the list above.",
				...(hints.length === 0 ? [] : [hintLines(hints)]),
				...whole,
				["Recent messages in this chat, oldest first:", ...(history.length === 0 ? ["none"] : history)].join("\n"),
				...(input.asked === undefined ? [] : [`The assistant asked the person this question: ${input.asked}. The person's comment on it is the last line of the words to read.`]),
			].join("\n\n");
			const facts: FoodFacts = { message: input.message, words: input.text, meals: factsMealsOf(meals), sentAt: input.sentAt, zone: deps.zone };
			return { needs, facts, shown: fullMealsOf(meals) };
		},
	});
}

/** One local model call that reads the message as food actions. `reading.ok` is false when no try gave an answer. */
function readOp(deps: WorkflowDeps): Op {
	return op({
		name: "food.read",
		label: "reading your message",
		where: "mac",
		inputs: { message: "private", needs: "private" },
		outputs: { reading: "private" },
		run: async (context, inputs) => {
			const built = buildContext({
				moment: "start",
				rules: FOOD_RULES,
				tools: "No tools.",
				needs: String(inputs.needs),
				lessons: [],
				message: String(inputs.message),
				goal: FOOD_GOAL,
			});
			const value = (await localStep(deps, context.task, context.step, built, FOOD_ACTIONS)) as FoodModelActions | undefined;
			return { reading: value === undefined ? { ok: false, actions: [] } : { ok: true, actions: value.actions } };
		},
	});
}

/** The log code of a checked action: `food.log`, `food.add`, `food.change`, `food.remove` or `food.none.<why>`. */
function codeOf(item: FoodChecked): string {
	return item.do === "none" ? `food.none.${item.why}` : `food.${item.do}`;
}

/** Checks each action code can check, and logs each decision by its code only. */
function checkOp(deps: WorkflowDeps): Op {
	return op({
		name: "food.check",
		label: "checking your food",
		where: "mac",
		inputs: { reading: "private", facts: "private" },
		outputs: { checked: "private" },
		run: async (context, inputs) => {
			const reading = inputs.reading as { ok: boolean; actions: FoodModelActions["actions"] };
			const facts = inputs.facts as FoodFacts;
			const checked: FoodChecked[] = reading.ok ? checkFoodActions(reading.actions, facts) : [{ do: "none", why: "no_reading" }];
			for (const item of checked) deps.log.write({ level: "info", component: "intake", task: String(context.task), code: codeOf(item) });
			return { checked };
		},
	});
}

/** Builds an op of this plan: its name, label and place are the same for every op of the food reader. */
export function op(fields: Omit<Op, "effects" | "where"> & { where?: Op["where"]; effects?: readonly string[] }): Op {
	return { effects: [], where: "mac", ...fields };
}

/** The three ops that read a message: the context, the read and the check. */
export function foodReaderOps(deps: WorkflowDeps): Op[] {
	return [contextOp(deps), readOp(deps), checkOp(deps)];
}

