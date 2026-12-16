/**
 * The intake's entry point for a message (architecture, section 4; ADR 7). The facts are read from the store, the binding
 * rules run in order, and the message goes where the first matching rule sends it. Every binding is logged.
 */
import { CONFIG } from "../config.ts";
import type { Kind } from "../core/runtime/types.ts";
import { recordDecision } from "../store/decisions.ts";
import { recentTaskOfKind, tasksOfMessage } from "../store/origins.ts";
import { sentOpenSince } from "../store/questions.ts";
import type { Bound } from "../workflows/bound.ts";
import { type Kinds, mark, say, startTask, type WorkflowDeps } from "../workflows/deps.ts";
import type { ReadingInput } from "../workflows/reading.ts";
import type { TrendInput } from "../workflows/trend.ts";
import { bind, type Binding, type BindingFacts } from "./binding.ts";
import { draftOf } from "./draft.ts";

/** A message from a chat, as the intake reads it. */
export interface Inbound {
	chatId: number;
	messageId: number;
	text: string | undefined;
	command: string | undefined;
	replyTo: number | undefined;
}

/** The facts the binding rules need, read from the store at the time the message arrived. */
export function factsOf(deps: WorkflowDeps, message: Inbound): BindingFacts {
	const since = new Date(deps.now().getTime() - CONFIG.intake.windowMinutes * 60_000).toISOString();
	const open = sentOpenSince(deps.db, since);
	const waiting = open.length === 1 ? open[0] : undefined;
	return {
		replyTasks: tasksOfMessage(deps.db, message.chatId, message.replyTo ?? null),
		command: message.command,
		recentLog: recentTaskOfKind(deps.db, since, CONFIG.intake.logKinds),
		waiting: waiting === undefined ? undefined : { question: waiting.id, task: waiting.task },
	};
}

/** The task a binding names, when it names one. */
function taskOf(binding: Binding): string | undefined {
	return "task" in binding ? binding.task : undefined;
}

/** Starts a reading of a message: code's draft goes with it, and the reading's question replies to the message. */
async function read(deps: WorkflowDeps, reading: Kind, message: Inbound, text: string, bound: Bound): Promise<void> {
	const input: ReadingInput = { chatId: message.chatId, messageId: message.messageId, text, drafts: draftOf(text), bound };
	await mark(deps, message, CONFIG.telegram.reactions.reading);
	await startTask(deps, reading, input, { message, role: "ask" });
}

/** `/trend`, a command, starts the trend workflow directly: the command already says what you want. */
async function trend(deps: WorkflowDeps, kind: Kind, message: Inbound, text: string): Promise<void> {
	const input: TrendInput = { chatId: message.chatId, messageId: message.messageId, text, bound: { rule: "command", command: "trend" } };
	await mark(deps, message, CONFIG.telegram.reactions.reading);
	await startTask(deps, kind, input, { message, role: "origin" });
}

/** The text is the answer to the one question still open. The task is told; the reply goes under that task. */
async function answer(deps: WorkflowDeps, message: Inbound, task: string, question: number, text: string): Promise<void> {
	const outcome = await deps.runtime().answer(Number(task), question, text);
	if (outcome === "delivered") {
		await say(deps, Number(task), message, CONFIG.telegram.noteText);
		await mark(deps, message, CONFIG.telegram.reactions.success);
		return;
	}
	await deps.ports.notify?.(message.chatId, CONFIG.telegram.noAnswerText, message.messageId);
	await mark(deps, message, CONFIG.telegram.reactions.failure);
}

/** Binds one message and acts on the binding. A message with no text cannot be read yet, so it is said so. */
export async function take(deps: WorkflowDeps, kinds: Kinds, message: Inbound): Promise<void> {
	if (message.text === undefined) {
		await deps.ports.notify?.(message.chatId, CONFIG.intake.unreadableText, message.messageId);
		await mark(deps, message, CONFIG.telegram.reactions.failure);
		return;
	}
	const binding = bind(factsOf(deps, message));
	recordDecision(deps.db, {
		kind: "binding",
		task: taskOf(binding),
		detail: { rule: binding.rule, chatId: message.chatId, messageId: message.messageId },
		at: deps.now().toISOString(),
	});
	const text = message.text;
	switch (binding.rule) {
		case "answer":
			return answer(deps, message, binding.task, binding.question, text);
		case "several":
			await deps.ports.notify?.(message.chatId, CONFIG.intake.ambiguousText, message.messageId);
			await mark(deps, message, CONFIG.telegram.reactions.failure);
			return;
		case "reply":
		case "recent":
			return read(deps, kinds.reading, message, text, { rule: binding.rule, task: binding.task });
		case "command":
			if (binding.command === "trend") return trend(deps, kinds.trend, message, text);
			return read(deps, kinds.reading, message, text, { rule: "command", command: binding.command });
		case "read":
			return read(deps, kinds.reading, message, text, { rule: "read" });
	}
}
