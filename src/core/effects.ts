/**
 * The one interface for side effects (ticket 41). Every change an op or a workflow makes outside its own step goes through
 * here: a stored weight, a reply, a reaction, a started task, a memory summary. Each effect is keyed by its task, its step and
 * its number in the step, so a step that runs again after a crash skips the effects it already made.
 */
import type { Unit } from "../intake/router/schema.ts";
import type { FeedbackInput } from "../store/feedback.ts";
import type { MealItem } from "../store/meals.ts";
import type { Training } from "../store/trainings.ts";
import type { Link, Message } from "../workflows/core/deps.ts";
import type { Kind, TaskRef } from "./runtime/types.ts";

export interface Effects {
	/** Stores a weight for the task, measured at `at` (when you sent it), and returns its kilograms, as the reply says them. */
	storeWeight(value: number, unit: Unit, at: string): string;
	/**
	 * Supersedes the weight of `rowTask` (ticket 43). A replacement is stored for this task, at the time the old row had; with none,
	 * the weight is removed. The old row is never edited.
	 */
	supersedeWeight(rowTask: string, replacement: { kg: number; at: string } | undefined): void;
	/** Stores the meal you ate for the task, at `at`, with its items (ticket 16). A meal is stored once per task. */
	storeMeal(at: string, items: MealItem[]): void;
	/**
	 * Supersedes the meal of `mealTask` (ticket 16), as supersedeWeight does: a replacement is stored for this task, at the time
	 * the old meal had; with none, the meal is removed. The old meal is never edited.
	 */
	supersedeMeal(mealTask: string, replacement: { at: string; items: MealItem[] } | undefined): void;
	/** Stores a training you did for the task, done at `at` (ticket 17). A message can store several; each call is stored once per step. */
	storeTraining(at: string, training: Training): void;
	/**
	 * Supersedes the training `trainingId` (ticket 17, round C), as supersedeMeal does: a replacement is stored for this task, at the time
	 * the old training had; with none, the training is removed. The old training is never edited.
	 */
	supersedeTraining(trainingId: number, replacement: { at: string; training: Training } | undefined): void;
	/**
	 * Stores a profile fact (ticket 18): a new version of the private item `id`, with `body` (your goal, as JSON). Earlier versions are kept.
	 */
	putFact(id: string, body: string): void;
	/** Sets your default grams for a food (ticket 16), from a correction you made. */
	setFoodDefault(foodId: number, grams: number): void;
	/** Stores your feedback on a reply (ticket 27), once per message. */
	storeFeedback(entry: FeedbackInput): void;
	/** Sends a reply to a message. */
	reply(message: Message, text: string): Promise<void>;
	/** Sets a reaction on a message. */
	react(message: Message, emoji: string): Promise<void>;
	/** Starts a task of a kind, and returns its number. */
	startTask(kind: Kind, input: unknown, link?: Link): Promise<TaskRef>;
	/** Writes the task's summary to memory. */
	summarize(body: string): void;
}

/** One effect a recording run saw, in order: its name and the arguments the step gave it. */
export interface EffectCall {
	kind: keyof Effects;
	args: unknown[];
}
