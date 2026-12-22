/**
 * The intake's entry point for a message (architecture, section 4; ADR 7 and ADR 35). The binding rules run in order, and the message
 * goes where the first matching rule sends it: a reply to a task, a command, or else the router (the reading). Every binding is logged.
 */
import { CONFIG } from "../config.ts";
import type { Kind } from "../core/runtime/types.ts";
import { recordDecision } from "../store/decisions.ts";
import { recordHistory } from "../store/history.ts";
import { tasksOfMessage } from "../store/origins.ts";
import { kindOfTask } from "../store/tasks.ts";
import { type Kinds, mark, sendKept, startTask, type WorkflowDeps } from "../workflows/deps.ts";
import type { TrendInput } from "../workflows/trend.ts";
import type { ReaderInput } from "../ops/weight-reader.ts";
import type { FoodInput } from "../ops/food-reader.ts";
import type { TrainingInput } from "../ops/training-context.ts";
import type { GoalInput } from "../ops/goal-reader.ts";
import type { FieldsInput } from "./fields-set.ts";
import { bind, type Binding, type BindingFacts } from "./binding.ts";
import { readingInput } from "./reading-input.ts";
import type { Bound } from "../workflows/bound.ts";

/** A message from a chat, as the intake reads it. */
export interface Inbound {
	chatId: number;
	messageId: number;
	text: string | undefined;
	command: string | undefined;
	replyTo: number | undefined;
	/** When you sent it, as an ISO string. */
	sentAt: string;
}

/** The facts the binding rules need, read from the store at the time the message arrived. */
export function factsOf(deps: WorkflowDeps, message: Inbound): BindingFacts {
	return {
		replyTasks: tasksOfMessage(deps.db, message.chatId, message.replyTo ?? null),
		command: message.command,
	};
}

/** The task a binding names, when it names one. */
function taskOf(binding: Binding): string | undefined {
	return "task" in binding ? binding.task : undefined;
}

/** Sends a text to the message's chat, as a reply to it, and keeps it in the history. Nothing is sent when no channel is connected. */
async function tell(deps: WorkflowDeps, message: Inbound, text: string): Promise<void> {
	const notify = deps.ports.notify;
	if (notify === undefined) return;
	await sendKept(deps.db, deps.now, notify, message.chatId, text, message.messageId);
}

/** Starts a reading of a message: the reading's router decides what the message is. */
async function read(deps: WorkflowDeps, reading: Kind, message: Inbound, text: string, bound: Bound): Promise<void> {
	await mark(deps, message, CONFIG.telegram.reactions.reading);
	await startTask(deps, reading, readingInput(message, text, message.sentAt, bound), { message, role: "ask", at: message.sentAt });
}

/**
 * A reply to a task's message. When the task's workflow is amended (the weight reader, ticket 50), the reply starts that amendment,
 * linked to the reply as its origin. Any other task is not changed by a reply: the message is read as a new one.
 */
async function follow(deps: WorkflowDeps, kinds: Kinds, message: Inbound, text: string, task: string): Promise<void> {
	const label = kindOfTask(deps.db, task);
	const amend = label === undefined ? undefined : kinds.amends[label];
	if (amend === undefined) return read(deps, kinds.reading, message, text, { rule: "reply" });
	await mark(deps, message, CONFIG.telegram.reactions.reading);
	const input: ReaderInput = { chatId: message.chatId, messageId: message.messageId, text, message: text, sentAt: message.sentAt, replyTo: message.replyTo, rule: "reply" };
	await startTask(deps, amend, input, { message, role: "origin", at: message.sentAt });
}

/** `/weight`, a command, starts the weight reader directly, with the words after the command as its message (ticket 50). */
async function weight(deps: WorkflowDeps, kind: Kind, message: Inbound, text: string): Promise<void> {
	const words = text.replace(/^\s*\/weight\b/iu, "").trim();
	const input: ReaderInput = { chatId: message.chatId, messageId: message.messageId, text: words, message: words, sentAt: message.sentAt, rule: "command" };
	await mark(deps, message, CONFIG.telegram.reactions.reading);
	await startTask(deps, kind, input, { message, role: "origin", at: message.sentAt });
}

/** `/food`, a command, starts the food plan directly, with the words after the command as its message (ticket 16). */
async function food(deps: WorkflowDeps, kind: Kind, message: Inbound, text: string): Promise<void> {
	const words = text.replace(/^\s*\/food\b/iu, "").trim();
	const input: FoodInput = { chatId: message.chatId, messageId: message.messageId, text: words, message: words, sentAt: message.sentAt, rule: "command", ...(message.replyTo === undefined ? {} : { replyTo: message.replyTo }) };
	await mark(deps, message, CONFIG.telegram.reactions.reading);
	await startTask(deps, kind, input, { message, role: "origin", at: message.sentAt });
}

/** `/train`, a command, starts the training plan directly, with the words after the command as its message (ticket 17). */
async function train(deps: WorkflowDeps, kind: Kind, message: Inbound, text: string): Promise<void> {
	const words = text.replace(/^\s*\/train\b/iu, "").trim();
	const input: TrainingInput = { chatId: message.chatId, messageId: message.messageId, text: words, message: words, sentAt: message.sentAt, rule: "command", ...(message.replyTo === undefined ? {} : { replyTo: message.replyTo }) };
	await mark(deps, message, CONFIG.telegram.reactions.reading);
	await startTask(deps, kind, input, { message, role: "origin", at: message.sentAt });
}

/** `/profile fields`, a command, starts the fields plan, which shows the fields Claude may see and asks about them (ticket 19). */
async function fields(deps: WorkflowDeps, kind: Kind, message: Inbound): Promise<void> {
	const input: FieldsInput = { chatId: message.chatId, messageId: message.messageId, text: "", message: "", sentAt: message.sentAt, rule: "command", mode: "show", comments: 0 };
	await mark(deps, message, CONFIG.telegram.reactions.reading);
	await startTask(deps, kind, input, { message, role: "origin", at: message.sentAt });
}

/**
 * `/profile`, a command, starts the goal plan with the words after the command and after "goal", as its message (ticket 18). `/profile fields`
 * starts the fields plan instead (ticket 19).
 */
async function profile(deps: WorkflowDeps, kinds: Kinds, message: Inbound, text: string): Promise<void> {
	const rest = text.replace(/^\s*\/profile\b/iu, "").trim();
	if (/^fields\b/iu.test(rest)) return fields(deps, kinds.fields, message);
	const words = rest.replace(/^goal\b/iu, "").trim();
	const input: GoalInput = { chatId: message.chatId, messageId: message.messageId, text: words, message: words, sentAt: message.sentAt, rule: "command", ...(message.replyTo === undefined ? {} : { replyTo: message.replyTo }) };
	await mark(deps, message, CONFIG.telegram.reactions.reading);
	await startTask(deps, kinds.goal, input, { message, role: "origin", at: message.sentAt });
}

/** `/trend`, a command, starts the trend workflow directly: the command already says what you want. */
async function trend(deps: WorkflowDeps, kind: Kind, message: Inbound, text: string): Promise<void> {
	const input: TrendInput = { chatId: message.chatId, messageId: message.messageId, text, bound: { rule: "command", command: "trend" }, sentAt: message.sentAt };
	await mark(deps, message, CONFIG.telegram.reactions.reading);
	await startTask(deps, kind, input, { message, role: "origin", at: message.sentAt });
}

/** A command starts the workflow it names: `/trend`, `/weight`, `/food` and `/train` start theirs; any other command is read as a message with its name. */
async function command(deps: WorkflowDeps, kinds: Kinds, message: Inbound, text: string, name: string): Promise<void> {
	if (name === "trend") return trend(deps, kinds.trend, message, text);
	if (name === "weight") return weight(deps, kinds.reader, message, text);
	if (name === "food") return food(deps, kinds.food, message, text);
	if (name === "train") return train(deps, kinds.training, message, text);
	if (name === "profile") return profile(deps, kinds, message, text);
	return read(deps, kinds.reading, message, text, { rule: "command", command: name });
}

/** Binds one message and acts on the binding. A message with no text cannot be read yet, so it is said so. */
export async function take(deps: WorkflowDeps, kinds: Kinds, message: Inbound): Promise<void> {
	if (message.text === undefined) {
		await tell(deps, message, CONFIG.intake.unreadableText);
		await mark(deps, message, CONFIG.telegram.reactions.failure);
		return;
	}
	// Your message is kept before it is bound, so the history holds it when the router reads it (ticket 49).
	recordHistory(deps.db, { chatId: message.chatId, messageId: message.messageId, fromYou: true, text: message.text, at: message.sentAt });
	const binding = bind(factsOf(deps, message));
	recordDecision(deps.db, {
		kind: "binding",
		task: taskOf(binding),
		detail: { rule: binding.rule, chatId: message.chatId, messageId: message.messageId },
		at: deps.now().toISOString(),
	});
	deps.log.write({ level: "info", component: "intake", task: taskOf(binding), code: `bound.${binding.rule}` });
	const text = message.text;
	switch (binding.rule) {
		case "several":
			await tell(deps, message, CONFIG.intake.ambiguousText);
			await mark(deps, message, CONFIG.telegram.reactions.failure);
			return;
		case "reply":
			return follow(deps, kinds, message, text, binding.task);
		case "command":
			return command(deps, kinds, message, text, binding.command);
		case "read":
			return read(deps, kinds.reading, message, text, { rule: "read" });
	}
}
