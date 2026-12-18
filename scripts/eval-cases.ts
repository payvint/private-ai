/**
 * The intake eval's cases: how a case file is parsed, and how one run's outcome is judged. Pure code, so the tests need no model
 * and no database. The runner (scripts/eval-intake.ts) does the sending and the settling.
 *
 * A case has `message` (one message) or `messages` (a conversation: sent in order). A message with `reply: "previous"` is a reply
 * to the bot's last sent message.
 */
import type { LocalClient, LocalReply } from "../src/models/ollama.ts";
import { numbersIn } from "../src/workflows/reply.ts";

export interface Step {
	text: string;
	reply?: "previous";
}

export interface Expect {
	/**
	 * The kilograms that must be stored, in any order, each within 0.2 kg. Storing nothing is also right when a question is asked
	 * instead: asking when unsure is a valid reply, so a question passes where a store was expected. Nothing stored and no question
	 * is a silent miss, and fails.
	 */
	stores: number[];
	/** Whether a question may, must, or must not be asked after the last message. */
	question: "forbidden" | "allowed" | "required";
	/** Text the last reply must contain. */
	replyHas?: string;
}

export interface Case {
	id: string;
	message?: string;
	messages?: Step[];
	expect: Expect;
}

/** What one run of a case did: the kilograms stored at the end, the questions asked after the last message, the replies in order. */
export interface Observed {
	stored: number[];
	questions: number;
	/** The texts of the questions with no answer at the end of the case: a weight one of them names is not held against the store. */
	openQuestions: string[];
	replies: string[];
	/** True when a reply was the workflow's read-failed or still-unsure text. */
	readFailed: boolean;
	/** True when the workflow was still running after the wait limit. */
	timedOut: boolean;
}

/** One local model call of a case, in order: its rules, its content, the reply and how long it took. */
export interface TracedCall {
	step: string;
	ms: number;
	content: string;
	reply: string;
}

/** Wraps a local client so each call is recorded in `calls`. The reply is returned unchanged. */
export function tracing(client: LocalClient, calls: TracedCall[], now: () => number = Date.now): LocalClient {
	return async (chat) => {
		const start = now();
		const reply: LocalReply = await client(chat);
		const rules = chat.items.filter((item) => item.part === "rules").map((item) => item.text);
		const content = chat.items.filter((item) => item.part === "content").map((item) => item.text);
		calls.push({ step: rules.join("\n").slice(0, 60), ms: now() - start, content: content.join("\n---\n"), reply: reply.text });
		return reply;
	};
}

/**
 * True when no task can make progress on its own: each is waiting for an answer, sleeping, or terminal. A pending or running
 * task is still working, so the runner keeps waiting.
 */
export function settled(live: readonly { status: string }[]): boolean {
	return live.every((task) => task.status === "waiting" || task.status === "sleeping" || task.status === "terminal");
}

const QUESTIONS = ["forbidden", "allowed", "required"];

function fail(id: string, problem: string): never {
	throw new Error(`eval case ${id}: ${problem}`);
}

function parseSteps(id: string, value: unknown): Step[] {
	if (!Array.isArray(value) || value.length === 0) fail(id, "messages must be a non-empty list");
	return value.map((item, i) => {
		const step = item as Partial<Step> | null;
		if (typeof step !== "object" || step === null || typeof step.text !== "string") fail(id, `message ${i + 1} needs a text`);
		if (step.reply !== undefined && step.reply !== "previous") fail(id, `message ${i + 1} has reply ${JSON.stringify(step.reply)}, only "previous" is allowed`);
		if (i === 0 && step.reply === "previous") fail(id, "the first message cannot reply to the previous one: there is no bot reply yet");
		return step.reply === undefined ? { text: step.text } : { text: step.text, reply: step.reply };
	});
}

function parseExpect(id: string, value: unknown): Expect {
	const expect = value as Partial<Expect> | null;
	if (typeof expect !== "object" || expect === null) fail(id, "expect is missing");
	if (!Array.isArray(expect.stores) || !expect.stores.every((kg) => typeof kg === "number")) fail(id, "expect.stores must be a list of numbers");
	if (!QUESTIONS.includes(expect.question as string)) fail(id, `expect.question must be one of ${QUESTIONS.join(", ")}`);
	if (expect.replyHas !== undefined && typeof expect.replyHas !== "string") fail(id, "expect.replyHas must be a text");
	return expect.replyHas === undefined
		? { stores: expect.stores, question: expect.question as Expect["question"] }
		: { stores: expect.stores, question: expect.question as Expect["question"], replyHas: expect.replyHas };
}

/** Parses the parsed cases.json. Throws, naming the case, when a case is malformed. */
export function parseCases(json: unknown): Case[] {
	if (!Array.isArray(json)) throw new Error("eval cases must be a list");
	return json.map((raw) => {
		const item = raw as Partial<Case> | null;
		if (typeof item !== "object" || item === null || typeof item.id !== "string") throw new Error("eval case without an id");
		const id = item.id;
		const hasOne = item.message !== undefined;
		const hasMany = item.messages !== undefined;
		if (hasOne === hasMany) fail(id, "needs exactly one of message or messages");
		if (hasOne && typeof item.message !== "string") fail(id, "message must be a text");
		const expect = parseExpect(id, item.expect);
		return hasOne ? { id, message: item.message, expect } : { id, messages: parseSteps(id, item.messages), expect };
	});
}

/**
 * The expected kilograms that no stored one matches (missing), and the stored ones no expected one matches (extra). Each expected
 * kilogram takes the first stored one within 0.2 kg, so the two lists hold what is left over on each side.
 */
export function kgDifference(stored: number[], expected: number[]): { missing: number[]; extra: number[] } {
	const extra = [...stored];
	const missing: number[] = [];
	for (const kg of expected) {
		const at = extra.findIndex((value) => Math.abs(value - kg) <= 0.2);
		if (at < 0) missing.push(kg);
		else extra.splice(at, 1);
	}
	return { missing, extra };
}

/** The reasons a case failed. An empty list means it passed. */
export function judgeOutcome(c: Case, outcome: Observed): string[] {
	const why: string[] = [];
	const asked = outcome.questions > 0;
	const storeOrAsk = outcome.stored.length === 0 && c.expect.stores.length > 0 && asked;
	const { missing, extra } = kgDifference(outcome.stored, c.expect.stores);
	// A weight an open question names is not held against the store: the question is still waiting for the person's answer.
	const named = (kg: number) => outcome.openQuestions.some((text) => numbersIn(text).some((value) => Math.abs(value - kg) <= 0.2));
	const unnamed = [...missing, ...extra].filter((kg) => !named(kg));
	if (unnamed.length > 0 && !storeOrAsk) why.push(`stored ${JSON.stringify(outcome.stored)}, expected ${JSON.stringify(c.expect.stores)}`);
	if (c.expect.question === "forbidden" && asked) why.push("asked a question");
	if (c.expect.question === "required" && !asked) why.push("no question");
	if (outcome.readFailed) why.push("read failed");
	if (outcome.timedOut) why.push("timed out");
	const last = outcome.replies.at(-1) ?? "";
	if (c.expect.replyHas !== undefined && !last.includes(c.expect.replyHas)) why.push(`last reply lacks ${JSON.stringify(c.expect.replyHas)}`);
	return why;
}

/** True when the two lists hold the same kilograms, in any order, each within 0.2 kg. */
export function sameKgs(actual: number[], expected: number[]): boolean {
	const { missing, extra } = kgDifference(actual, expected);
	return missing.length === 0 && extra.length === 0;
}
