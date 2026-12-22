/**
 * What the workflows share (architecture, sections 4 and 11). The gateway is built on first use, so a host that never runs a
 * model step needs no Claude sign-in. The runtime exists only after the workflows are built, so it is read on use. A reply
 * goes out through the port the Telegram intake fills in, and is recorded under the task that sent it.
 */
import type { JsonSchema } from "@earendil-works/pi-schema";
import type { DatabaseSync } from "node:sqlite";
import { CONFIG } from "../config.ts";
import type { BuiltContext } from "../context/builder.ts";
import type { Kind, Runtime, TaskRef } from "../core/runtime/types.ts";
import type { AppLog } from "../log/app-log.ts";
import { type GatewayOptions, runStep } from "../models/gateway.ts";
import type { StepRequest } from "../models/types.ts";
import { hasTaskSummary, saveTaskSummary } from "../store/memory.ts";
import { recordHistory } from "../store/history.ts";
import { recordMessage } from "../store/origins.ts";
import { createTask } from "../store/tasks.ts";

/** Sends a text as a reply to a message, and returns the new message's ID. */
export type Notifier = (chatId: number, text: string, replyTo: number) => Promise<number>;

/** Sets the reaction a bot shows on a message. A new reaction replaces the last one. */
export type Reactor = (chatId: number, messageId: number, emoji: string) => Promise<void>;

export interface Ports {
	notify?: Notifier;
	react?: Reactor;
}

export interface WorkflowDeps {
	db: DatabaseSync;
	log: AppLog;
	gateway: () => GatewayOptions;
	now: () => Date;
	ports: Ports;
	runtime: () => Runtime;
	/** The zone a local day is counted in (undefined = the Mac's zone). */
	zone?: string;
	/** The food list (nutrition.db), opened read-only; undefined when the file is missing (ticket 16). */
	nutrition?: () => DatabaseSync | undefined;
}

/** The task kinds the intake starts: the reading (the router), the trend answer, and the weight reader (weight@2). `amends` maps a
 * kind's label, such as "weight@1", to the kind that amends it: a reply to such a task starts that kind (ticket 43, and ticket 50 for
 * the reader). */
export interface Kinds {
	reading: Kind;
	trend: Kind;
	reader: Kind;
	/** The food plan, food@1, which `/food` starts (ticket 16). */
	food: Kind;
	/** The training plan, training@1, which `/train` starts (ticket 17). */
	training: Kind;
	/** The goal plan, goal@1, which `/profile` starts (ticket 18). */
	goal: Kind;
	/** The fields plan, fields@1, which `/profile fields` starts (ticket 19). */
	fields: Kind;
	amends: Readonly<Record<string, Kind>>;
}

/** A message in a chat, by its chat and message IDs. */
export interface Message {
	chatId: number;
	messageId: number;
}

/** How a task is linked to a message: an origin is a message the user sees as the task's own (the reply goes there); an ask is a
 * message a reading task read, kept only so its question is a reply to it. */
export type Link = { message: Message; role: "origin" | "ask"; at?: string };

/** The kind's name and version, as the runtime and the store name it, such as "reading@1". */
export function labelOf(kind: Kind): string {
	return `${kind.name}@${kind.version}`;
}

/**
 * Sends a text through the notify port, and keeps it in the chat history (ticket 49). Every text the workflows send goes through
 * here, so the history holds what the bot said. Returns the new message's ID.
 */
export async function sendKept(db: DatabaseSync, now: () => Date, notify: Notifier, chatId: number, text: string, replyTo: number): Promise<number> {
	const sent = await notify(chatId, text, replyTo);
	recordHistory(db, { chatId, messageId: sent, fromYou: false, text, at: now().toISOString() });
	return sent;
}

/** Sends a reply for a task, and records it under that task. Throws when no channel is connected. */
export async function say(deps: WorkflowDeps, task: TaskRef, message: Message, text: string): Promise<void> {
	const notify = deps.ports.notify;
	if (notify === undefined) throw new Error("no channel is connected to reply on");
	const sent = await sendKept(deps.db, deps.now, notify, message.chatId, text, message.messageId);
	recordMessage(deps.db, { chatId: message.chatId, messageId: sent, task: String(task), role: "reply", at: deps.now().toISOString() });
}

/** Marks a message with a reaction. A reaction that fails is logged, and the task goes on without it. */
export async function mark(deps: WorkflowDeps, message: Message, emoji: string): Promise<void> {
	try {
		await deps.ports.react?.(message.chatId, message.messageId, emoji);
	} catch {
		deps.log.write({ level: "warn", component: "telegram", code: "telegram.reaction" });
	}
}

/**
 * Starts a task of a kind, and creates its row in the tasks table, which its questions refer to. The row is created right
 * after the start: a phase asks nothing before its first model call returns, so the row always exists first.
 */
export async function startTask(deps: WorkflowDeps, kind: Kind, input: unknown, link?: Link): Promise<TaskRef> {
	const at = deps.now().toISOString();
	const task = await deps.runtime().start(kind, input);
	createTask(deps.db, { id: String(task), plan: { kind: labelOf(kind) }, at });
	if (link !== undefined) {
		recordMessage(deps.db, {
			chatId: link.message.chatId,
			messageId: link.message.messageId,
			task: String(task),
			role: link.role,
			kind: labelOf(kind),
			at: link.at ?? at,
		});
	}
	return task;
}

/**
 * One model step on the local model, with the context built for it. A step that gives no value is tried again, up to
 * models.local.attempts tries in all: a model can break its schema on one try and keep to it on the next. Undefined when no try
 * gave a value; each try's record says why. The gateway checks the output against the schema before it returns it.
 */
export async function localStep(
	deps: WorkflowDeps,
	task: TaskRef,
	step: string,
	built: BuiltContext,
	schema: JsonSchema,
	temperature?: number,
): Promise<unknown> {
	const gateway = deps.gateway();
	const request: StepRequest = {
		kind: "local",
		klass: "answer",
		task: String(task),
		step,
		items: built.items,
		schema,
		manifest: built.manifest,
		texts: built.texts,
		...(temperature === undefined ? {} : { temperature }),
	};
	let outcome = await runStep(gateway, request);
	for (let tries = 1; outcome.status !== "done" && tries < CONFIG.models.local.attempts; tries++) {
		outcome = await runStep(gateway, request);
	}
	return outcome.status === "done" ? outcome.value : undefined;
}

/**
 * A task's close: its summary goes to memory, labelled private (the weight and the trend are yours). Written once: a close that
 * runs again after a crash leaves the first summary as it is.
 */
export function summarize(deps: WorkflowDeps, task: TaskRef, body: string): void {
	if (hasTaskSummary(deps.db, String(task))) return;
	saveTaskSummary(deps.db, { task: String(task), body, label: "private", at: deps.now().toISOString() });
}

