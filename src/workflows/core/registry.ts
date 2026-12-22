/**
 * What the workflow list declares, read and checked once, when the host builds the workflows: every kind's label, the commands, the
 * router's parts each workflow takes, and the amendments. A list that two workflows contradict throws here, before anything runs.
 */
import type { Kind } from "../../core/runtime/types.ts";
import { labelOf } from "./deps.ts";
import type { Command, PartHandler, WorkflowModule } from "./module.ts";

/** The reading's own label: the reading is built by the intake, not by a workflow, and some ops start it. */
export const READING = "reading@1";

/** The router's parts the reading keeps: an answer goes to the open question, and a feedback is stored. */
const READING_PARTS: ReadonlySet<string> = new Set(["answer", "feedback"]);

/** Checks the labels of the kinds the list builds: the reading's, every plan's and every retired kind's. Two with one label throw. */
export function checkLabels(modules: readonly WorkflowModule[]): void {
	const plans = modules.flatMap((module) => module.plans.map((entry) => `${entry.name}@${entry.version}`));
	const retired = modules.flatMap((module) => (module.retired ?? []).map(labelOf));
	const seen = new Set<string>();
	for (const label of [READING, ...plans, ...retired]) {
		if (seen.has(label)) throw new Error(`two kinds have the label ${label}`);
		seen.add(label);
	}
}

/** Every command of the list, by name. Two workflows with one command throw. */
export function commandsOf(modules: readonly WorkflowModule[]): Map<string, Command> {
	const commands = new Map<string, Command>();
	for (const [name, command] of modules.flatMap((module) => Object.entries(module.commands ?? {}))) {
		if (commands.has(name)) throw new Error(`two workflows have the command ${name}`);
		commands.set(name, command);
	}
	return commands;
}

/** The handlers of each part kind, in list order. A workflow that takes a part the reading keeps throws. */
export function partsOf(modules: readonly WorkflowModule[]): Map<string, PartHandler[]> {
	const parts = new Map<string, PartHandler[]>();
	for (const [kind, handler] of modules.flatMap((module) => Object.entries(module.parts ?? {}))) {
		if (READING_PARTS.has(kind)) throw new Error(`a workflow takes the router's ${kind} parts, which the reading keeps`);
		parts.set(kind, [...(parts.get(kind) ?? []), handler]);
	}
	return parts;
}

/** The kind a reply to a task of each label starts. An amendment to a label no workflow has throws. */
export function amendsOf(modules: readonly WorkflowModule[], kinds: ReadonlyMap<string, Kind>): Record<string, Kind> {
	const amends: Record<string, Kind> = {};
	for (const [from, to] of modules.flatMap((module) => Object.entries(module.amends ?? {}))) {
		const kind = kinds.get(to);
		if (kind === undefined) throw new Error(`the amendment of ${from} is ${to}, which no workflow has`);
		amends[from] = kind;
	}
	return amends;
}

/** A kind by its label, from the built kinds. A label no workflow has throws: a workflow asked for a kind that is not in the list. */
export function lookupOf(kinds: ReadonlyMap<string, Kind>): (label: string) => Kind {
	return (label) => {
		const kind = kinds.get(label);
		if (kind === undefined) throw new Error(`no workflow has the kind ${label}`);
		return kind;
	};
}
