/**
 * The context builder (architecture, section 5; ADR 6). Code builds each model call's context, in a fixed order from stable
 * to specific: the rules, the tools, what the workflow needs, the lessons, the brief, and the goal last. Milestone 1 has two
 * moments: "start", when a step begins, and "resume", when a task is woken by your answer and rebuilds its context from its
 * record. Every built context comes with a manifest: the parts it has, their labels, versions and size, for the call log.
 * The texts of the parts come with it too, so the gateway can keep them and a past context can be rebuilt (rebuild.ts).
 */
import { createHash } from "node:crypto";
import { CONFIG } from "../config.ts";
import type { Item, PartText } from "../models/types.ts";

export type Moment = "start" | "resume";
export type Label = "private" | "public";

export interface Lesson {
	id: string;
	/** The memory item's current version, as memory.ts numbers it. */
	version: number;
	label: Label;
	body: string;
}

export interface BuildInput {
	moment: Moment;
	/** Role, privacy class and output format. */
	rules: string;
	/** The tools this step may use, in a fixed order. "No tools." when there are none. */
	tools: string;
	/** What the workflow declares it needs, such as profile facts. Empty when it needs none. */
	needs: string;
	/** The approved lessons for this workflow. */
	lessons: readonly Lesson[];
	/** The message, as you sent it. */
	message: string;
	/** On resume: the question that was asked, and the answer that woke the task. */
	question?: { text: string; answer?: string };
	/** The goal and the expected output. It comes last. */
	goal: string;
}

export interface ManifestPart {
	name: string;
	label: Label;
	/** The memory item this part came from, for a lesson. */
	id?: string;
	/** The memory item's version, for a lesson. */
	itemVersion?: number;
	/** The first 12 hex characters of the SHA-256 of the part's exact text. */
	version: string;
	chars: number;
	tokens: number;
}

export interface Manifest {
	version: 1;
	moment: Moment;
	parts: ManifestPart[];
	tokens: number;
}

export interface BuiltContext {
	items: Item[];
	manifest: Manifest;
	/** The text of each part, for the store. Parts are in the same order as the manifest's. */
	texts: PartText[];
}

/** The part of the request each part goes into: the rules are the system prompt, the rest is content. */
const PART_KINDS: Record<string, Item["part"]> = { rules: "rules", tools: "rules" };

/** The first 12 hex characters of the SHA-256 of a text. It names the text: the same text always has the same version. */
export function versionOf(text: string): string {
	return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);
}

/** One item of a request, from a part's name, label and text. The builder and rebuild both assemble items with it. */
export function itemOf(name: string, label: Label, text: string): Item {
	return { label, part: PART_KINDS[name] ?? "content", text };
}

/** The brief: the message, and on resume the question and its answer, read back from the task's record. */
function briefText(input: BuildInput): string {
	if (input.question === undefined || input.moment !== "resume") return `Input:\n${input.message}`;
	const answer = input.question.answer === undefined ? "No answer came in time." : `Your answer: ${input.question.answer}`;
	return `Input:\n${input.message}\n\nQuestion asked: ${input.question.text}\n${answer}`;
}

interface Part {
	name: string;
	label: Label;
	text: string;
	id?: string;
	itemVersion?: number;
}

/** The parts of a context in order. Empty parts are left out. */
function partsOf(input: BuildInput): Part[] {
	const parts: Part[] = [
		{ name: "rules", label: "public", text: input.rules },
		{ name: "tools", label: "public", text: input.tools },
		{ name: "needs", label: "private", text: input.needs },
		...input.lessons.map((lesson) => ({ name: "lesson", label: lesson.label, text: lesson.body, id: lesson.id, itemVersion: lesson.version })),
		{ name: "brief", label: "private", text: briefText(input) },
		{ name: "goal", label: "public", text: input.goal },
	];
	return parts.filter((part) => part.text.trim() !== "");
}

/** An estimate of the tokens in a text, from the characters per token config.json gives. A model's own count comes later. */
function tokensOf(text: string): number {
	return Math.ceil(text.length / CONFIG.intake.charsPerToken);
}

/** The manifest entry of a part: its name, label, versions, and size. */
function manifestPartOf(part: Part): ManifestPart {
	return {
		name: part.name,
		label: part.label,
		...(part.id === undefined ? {} : { id: part.id }),
		...(part.itemVersion === undefined ? {} : { itemVersion: part.itemVersion }),
		version: versionOf(part.text),
		chars: part.text.length,
		tokens: tokensOf(part.text),
	};
}

/** Builds the context for a model call, with its manifest and the texts of its parts. */
export function buildContext(input: BuildInput): BuiltContext {
	const parts = partsOf(input);
	const manifest = parts.map(manifestPartOf);
	return {
		items: parts.map((part) => itemOf(part.name, part.label, part.text)),
		manifest: { version: 1, moment: input.moment, parts: manifest, tokens: manifest.reduce((sum, part) => sum + part.tokens, 0) },
		texts: parts.map((part) => ({ version: versionOf(part.text), name: part.name, label: part.label, text: part.text })),
	};
}
