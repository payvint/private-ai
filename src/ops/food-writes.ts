/**
 * The writes of the food reader (ticket 16, round 2a): the act op builds the writes from the checked actions, the matches and the
 * meals shown (intake/food-build.ts). A question holds them as pending; otherwise they are written now, through the effects, and
 * the written list says what each one did for the reply. `applyWrites` is shared with the answer step, which writes a pending list.
 */
import type { Effects } from "../core/effects.ts";
import type { Op } from "../core/ops.ts";
import { buildFoodWrites, type FullMeal, type Match, type Write } from "../intake/food-build.ts";
import type { FoodChecked, FoodFacts } from "../intake/food-check.ts";
import { foodById } from "../ops/nutrition/search.ts";
import type { MealItem } from "../store/meals.ts";
import { foodDefault } from "../store/meals.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import { op } from "./food-reader.ts";

/** What a write did, as the reply says it: a new meal, an update, the removal of an item, or of the meal. */
export interface Written {
	kind: "log" | "updated" | "removedItem" | "removedMeal";
	/** When the meal was eaten. */
	at: string;
	/** The meal's items after the write (for a log, the logged items). Empty when the meal is gone. */
	items: MealItem[];
	/** The items the write changed or added (the lines the reply shows for them). */
	changed: MealItem[];
	/** The words of the items the write removed. */
	removed: string[];
}

/**
 * Writes each write through the effects, in order, and returns what each did. A log stores its meal; an edit supersedes the meal (with
 * the new items, or with none when every item is gone) and sets each changed food's default grams.
 */
export function applyWrites(effects: Effects, writes: readonly Write[]): Written[] {
	return writes.map((write): Written => {
		if (write.do === "log") {
			effects.storeMeal(write.at, write.items);
			return { kind: "log", at: write.at, items: write.items, changed: write.items, removed: [] };
		}
		effects.supersedeMeal(write.mealTask, write.items === null ? undefined : { at: write.at, items: write.items });
		for (const change of write.defaults) effects.setFoodDefault(change.foodId, change.grams);
		return { kind: write.kind, at: write.at, items: write.items ?? [], changed: write.changed, removed: write.removed };
	});
}

/** The act op: builds the writes, and either writes them, or holds them with the question that must be answered first. */
export function actOp(deps: WorkflowDeps): Op {
	return op({
		name: "food.act",
		label: "saving your food",
		inputs: { checked: "private", matches: "private", noDatabase: "private", shown: "private", facts: "private" },
		outputs: { written: "private", pending: "private", question: "private", notFound: "private", allNotFound: "private", noDatabase: "private" },
		effects: ["storeMeal", "supersedeMeal", "setFoodDefault"],
		run: async (context, inputs) => {
			const none = { written: [], pending: [], question: null, notFound: [], allNotFound: false };
			if (inputs.noDatabase === true) return { ...none, noDatabase: true };
			const nutrition = deps.nutrition?.();
			const facts = inputs.facts as FoodFacts;
			const built = buildFoodWrites({
				checked: inputs.checked as FoodChecked[],
				matches: inputs.matches as Match[],
				shown: inputs.shown as Record<number, FullMeal>,
				sentAt: facts.sentAt,
				defaultOf: (foodId) => foodDefault(deps.db, foodId),
				foodOf: (foodId) => (nutrition === undefined ? undefined : foodById(nutrition, foodId)),
			});
			const shared = { notFound: built.notFound, allNotFound: built.allNotFound, noDatabase: false };
			if (built.question !== null) return { ...shared, written: [], pending: built.writes, question: built.question };
			return { ...shared, written: applyWrites(context.effects, built.writes), pending: [], question: null };
		},
	});
}
