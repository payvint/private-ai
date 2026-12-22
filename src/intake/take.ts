/**
 * The intake's entry point for a message (architecture, section 4; ADR 7 and ADR 35). The binding rules run in order, and the message
 * goes where the first matching rule sends it: a reply to a task, a command, or else the router (the reading). Every binding is logged.
 */
import { CONFIG } from "../config.ts";
import type { Kind } from "../core/runtime/types.ts";
import { recordDecision } from "../store/decisions.ts";
import { recordHistory } from "../store/history.ts";
import { lastRepliedTask, recordFeedback } from "../store/feedback.ts";
import { tasksOfMessage } from "../store/origins.ts";
import { kindOfTask } from "../store/tasks.ts";
import { mark, sendKept, startTask, type WorkflowDeps } from "../workflows/core/deps.ts";
import type { Registry } from "../workflows/core/module.ts";
import { bind, type Binding, type BindingFacts } from "./binding/rules.ts";
import { readingInput } from "./router/input.ts";
import type { Bound } from "./binding/bound.ts";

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
async function follow(deps: WorkflowDeps, registry: Registry, message: Inbound, text: string, task: string): Promise<void> {
	const label = kindOfTask(deps.db, task);
	const amend = label === undefined ? undefined : registry.amends[label];
	if (amend === undefined) return read(deps, registry.reading, message, text, { rule: "reply" });
	await mark(deps, message, CONFIG.telegram.reactions.reading);
	const input = { chatId: message.chatId, messageId: message.messageId, text, message: text, sentAt: message.sentAt, replyTo: message.replyTo, rule: "reply" };
	await startTask(deps, amend, input, { message, role: "origin", at: message.sentAt });
}

/**
 * The task a feedback points to: the task of the message it replies to, when that is exactly one; none when that message belongs to
 * several tasks; else the last task that had a reply in the chat (ticket 27).
 */
function feedbackTask(deps: WorkflowDeps, message: Inbound): string | undefined {
	const tasks = tasksOfMessage(deps.db, message.chatId, message.replyTo ?? null);
	if (tasks.length === 1) return tasks[0];
	if (tasks.length > 1) return undefined;
	return lastRepliedTask(deps.db, message.chatId);
}

/**
 * `/feedback <text>` stores your words with the task they point to (ticket 27), and starts nothing and calls no model. A feedback that
 * was stored already (the same message taken again) is not noted a second time.
 */
async function feedback(deps: WorkflowDeps, message: Inbound, text: string): Promise<void> {
	const words = text.replace(/^\s*\/feedback\b/iu, "").trim();
	if (words === "") return tell(deps, message, CONFIG.intake.feedbackEmptyText);
	const stored = recordFeedback(deps.db, {
		chatId: message.chatId,
		messageId: message.messageId,
		taskId: feedbackTask(deps, message),
		replyTo: message.replyTo,
		text: words,
		at: message.sentAt,
	});
	if (stored) await tell(deps, message, CONFIG.intake.feedbackNotedText);
}

/**
 * A command starts the task its workflow gives for it (the workflow list's commands, such as `/weight` or `/food`), linked to the
 * message as its origin. A command no workflow has is read as a message with its name.
 */
async function command(deps: WorkflowDeps, registry: Registry, message: Inbound, text: string, name: string): Promise<void> {
	const handler = registry.commands.get(name);
	if (handler === undefined) return read(deps, registry.reading, message, text, { rule: "command", command: name });
	const start = handler(message, text);
	const kind = registry.kindOf(start.kind);
	await mark(deps, message, CONFIG.telegram.reactions.reading);
	await startTask(deps, kind, start.input, { message, role: "origin", at: message.sentAt });
}

/** Binds one message and acts on the binding. A message with no text cannot be read yet, so it is said so. */
export async function take(deps: WorkflowDeps, registry: Registry, message: Inbound): Promise<void> {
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
			return follow(deps, registry, message, text, binding.task);
		case "command":
			return command(deps, registry, message, text, binding.command);
		case "feedback":
			return feedback(deps, message, text);
		case "read":
			return read(deps, registry.reading, message, text, { rule: "read" });
	}
}
