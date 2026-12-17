/**
 * The one interface for side effects (ticket 41). Every change an op or a workflow makes outside its own step goes through
 * here: a stored weight, a reply, a reaction, a started task, a memory summary. Each effect is keyed by its task, its step and
 * its number in the step, so a step that runs again after a crash skips the effects it already made.
 */
import type { Unit } from "../intake/reading-schema.ts";
import type { Link, Message } from "../workflows/deps.ts";
import type { Kind, TaskRef } from "./runtime/types.ts";

export interface Effects {
	/** Stores a weight for the task, measured at `at` (when you sent it), and returns its kilograms, as the reply says them. */
	storeWeight(value: number, unit: Unit, at: string): string;
	/**
	 * Supersedes the weight of `rowTask` (ticket 43). A replacement is stored for this task, at the time the old row had; with none,
	 * the weight is removed. The old row is never edited.
	 */
	supersedeWeight(rowTask: string, replacement: { kg: number; at: string } | undefined): void;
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
