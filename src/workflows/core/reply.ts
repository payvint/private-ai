/**
 * The reply op (architecture, sections 4 and 10). The local model writes a reply from a task's facts, and code checks that every
 * number in it is one of the facts' numbers. A reply that fails is written again once, with the numbers that failed named. If it
 * fails again, code writes the reply from the facts (this ticket's choice), and the case becomes a lesson candidate.
 */
import { obj, str } from "@earendil-works/pi-schema";
import { CONFIG } from "../../config.ts";
import { buildContext } from "../../context/builder.ts";
import type { TaskRef } from "../../core/runtime/types.ts";
import { recordLessonCandidate } from "../../store/lesson-candidates.ts";
import { localStep, type Message, type WorkflowDeps } from "./deps.ts";
import { REPLY_GOAL, REPLY_RULES } from "../../intake/router/prompts.ts";

/** The reply the model returns, in the schema ollama is asked to follow. */
const REPLY = obj({ reply: str() });

/** The numbers in a text. "1,480" with a thousands comma is one number; "70,2" with a decimal comma is 70.2. */
export function numbersIn(text: string): number[] {
	const found: number[] = [];
	for (const match of text.matchAll(/\d+(?:[.,]\d+)*/g)) {
		const token = match[0];
		const normal = /^\d{1,3}(,\d{3})+$/.test(token) ? token.replaceAll(",", "") : token.replace(",", ".");
		const value = Number(normal);
		if (Number.isFinite(value)) found.push(value);
	}
	return found;
}

const keyOf = (value: number): string => value.toFixed(6);

/** The distinct numbers in a text that are not among the facts' numbers. */
export function numbersOutside(text: string, facts: readonly number[]): number[] {
	const known = new Set(facts.map(keyOf));
	return [...new Set(numbersIn(text).filter((value) => !known.has(keyOf(value))))];
}

export interface ReplyInput extends Message {
	task: TaskRef;
	/** The workflow that asks, for a lesson candidate. */
	workflow: string;
	/** The facts the reply may use, one line each: what code read or computed. */
	facts: readonly string[];
	/** The message the reply answers, as you wrote it. Empty when there is none. */
	brief: string;
}

/** One model call that writes a reply. `failed` names the numbers the last reply used that the facts do not have. */
async function writeOnce(deps: WorkflowDeps, input: ReplyInput, failed: readonly number[]): Promise<string | undefined> {
	const notes =
		failed.length === 0
			? []
			: [`Your last reply used numbers that are not in the facts: ${failed.join(", ")}. Write it again with only the numbers in the facts.`];
	const built = buildContext({
		moment: "start",
		rules: REPLY_RULES,
		tools: "No tools.",
		needs: [...input.facts, ...notes].join("\n"),
		lessons: [],
		message: input.brief,
		goal: REPLY_GOAL,
	});
	const value = await localStep(deps, input.task, "reply", built, REPLY);
	const reply = (value as { reply?: unknown } | undefined)?.reply;
	return typeof reply === "string" ? reply : undefined;
}

/**
 * The reply to send for a task. Its numbers are checked against the facts. At most `CONFIG.reply.attempts` tries; then the
 * facts themselves are the reply, and the case is kept as a lesson candidate.
 */
export async function replyFor(deps: WorkflowDeps, input: ReplyInput): Promise<string> {
	const known = numbersIn(input.facts.join("\n"));
	let failed: number[] = [];
	for (let attempt = 1; attempt <= CONFIG.reply.attempts; attempt++) {
		const text = await writeOnce(deps, input, failed);
		if (text === undefined) break;
		failed = numbersOutside(text, known);
		if (failed.length === 0) return text;
		deps.log.write({ level: "warn", component: "reply", task: String(input.task), code: "reply.numbers" });
	}
	if (failed.length > 0) {
		recordLessonCandidate(deps.db, {
			task: String(input.task),
			workflow: input.workflow,
			body: `The reply used numbers the facts do not have: ${failed.join(", ")}.`,
			at: deps.now().toISOString(),
		});
	}
	return input.facts.join("\n");
}
