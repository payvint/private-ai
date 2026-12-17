/**
 * The context builder (architecture, section 5; ADR 6). Code builds each model call's context, in a fixed order from stable
 * to specific: the rules, the tools, what the workflow needs, the lessons, the brief, and the goal last. Milestone 1 has two
 * moments: "start", when a step begins, and "resume", when a task is woken by your answer and rebuilds its context from its
 * record. Every built context comes with a manifest: the parts it has, their labels and their size, for the call log.
 */
import { CONFIG } from "../config.ts";
import type { Item } from "../models/types.ts";

export type Moment = "start" | "resume";
export type Label = "private" | "public";

export interface Lesson {
	id: string;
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
}

/** The brief: the message, and on resume the question and its answer, read back from the task's record. */
function briefText(input: BuildInput): string {
	if (input.question === undefined || input.moment !== "resume") return input.message;
	const answer = input.question.answer === undefined ? "No answer came in time." : `Your answer: ${input.question.answer}`;
	return `${input.message}\n\nQuestion asked: ${input.question.text}\n${answer}`;
}

/** The parts of a context in order, with the label and the part of the request each one goes into. Empty parts are left out. */
function partsOf(input: BuildInput): { name: string; label: Label; part: Item["part"]; text: string; id?: string }[] {
	const parts: { name: string; label: Label; part: Item["part"]; text: string; id?: string }[] = [
		{ name: "rules", label: "public", part: "rules", text: input.rules },
		{ name: "tools", label: "public", part: "rules", text: input.tools },
		{ name: "needs", label: "private", part: "content", text: input.needs },
		...input.lessons.map((lesson) => ({ name: "lesson", label: lesson.label, part: "content" as const, text: lesson.body, id: lesson.id })),
		{ name: "brief", label: "private", part: "content", text: briefText(input) },
		{ name: "goal", label: "public", part: "content", text: input.goal },
	];
	return parts.filter((part) => part.text.trim() !== "");
}

/** An estimate of the tokens in a text, from the characters per token config.json gives. A model's own count comes later. */
function tokensOf(text: string): number {
	return Math.ceil(text.length / CONFIG.intake.charsPerToken);
}

/** Builds the context for a model call, with its manifest. */
export function buildContext(input: BuildInput): BuiltContext {
	const parts = partsOf(input);
	const manifest: ManifestPart[] = parts.map((part) => ({
		name: part.name,
		label: part.label,
		...(part.id === undefined ? {} : { id: part.id }),
		chars: part.text.length,
		tokens: tokensOf(part.text),
	}));
	return {
		items: parts.map((part) => ({ label: part.label, part: part.part, text: part.text })),
		manifest: { version: 1, moment: input.moment, parts: manifest, tokens: manifest.reduce((sum, part) => sum + part.tokens, 0) },
	};
}
