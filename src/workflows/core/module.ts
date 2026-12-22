/**
 * What a workflow folder declares, in its own index.ts: its plans, its ops, its commands, the router's parts it takes, and the kinds
 * a reply to its tasks starts. The shared files read the list of them (src/workflows/index.ts), so a new workflow is its folder and
 * one line in that list.
 */
import type { Op } from "../../core/ops.ts";
import type { Plan } from "../../core/plan.ts";
import type { Kind } from "../../core/runtime/types.ts";
import type { Inbound } from "../../intake/take.ts";
import type { ReadingInput } from "../../intake/router/reading.ts";
import type { Part } from "../../intake/router/schema.ts";
import type { WorkflowDeps } from "./deps.ts";

/** A task to start: the kind by its label ("food@1"), and its input. */
export interface Start {
	kind: string;
	input: unknown;
}

/** What a workflow's ops are built with: the deps, and every kind by its label, read on use (the kinds are built after the ops). */
export interface Built {
	deps: WorkflowDeps;
	kindOf(label: string): Kind;
}

/** A part of a message the router gave: the reading's input, your typed comment when the phase reads one, the clock, and the part. */
export interface PartStart {
	input: ReadingInput;
	comment?: string;
	now: () => Date;
	part: Part;
}

/** A command's handler: the task a command's message starts, from the message and its text. */
export type Command = (message: Inbound, text: string) => Start;

/** A part's handler: the task the part starts, or undefined when the part is not this workflow's. */
export type PartHandler = (start: PartStart) => Start | undefined;

/** One workflow folder: what it runs, and how a message reaches it. */
export interface WorkflowModule {
	/** Its fixed plans, each run as a kind with this name and version (label name@version). */
	plans: readonly { name: string; version: number; plan: Plan }[];
	/** The ops its plans use. */
	ops(built: Built): readonly Op[];
	/** Its commands, by name without the slash: the task a command's message starts. */
	commands?: Readonly<Record<string, Command>>;
	/** The router's parts it takes, by part kind: the task the part starts, or undefined when the part is not this workflow's. */
	parts?: Readonly<Record<string, PartHandler>>;
	/** A reply to a task of one of these labels starts the kind of the given label (its amendment). */
	amends?: Readonly<Record<string, string>>;
	/** Kinds kept registered so old tasks can resume, such as a retired plan. */
	retired?: readonly Kind[];
}

/** The workflows as the intake sees them, built from the list. */
export interface Registry {
	reading: Kind;
	kindOf(label: string): Kind;
	commands: ReadonlyMap<string, Command>;
	parts: ReadonlyMap<string, readonly PartHandler[]>;
	amends: Readonly<Record<string, Kind>>;
}
