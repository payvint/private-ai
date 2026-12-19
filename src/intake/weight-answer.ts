/**
 * The choices of a question the weight reader asks you, and what your answer does (ticket 50). A question has buttons: yes or no for a
 * body, change or removal; kg or lb for a unit; each kilogram, then neither, for a which. Your answer is a button's words, or what you
 * typed: a typed answer that matches no choice is read by its numbers (a which) or its unit word (a unit). This file is pure.
 */
import { CONFIG } from "../config.ts";
import { formatKg } from "../workflows/text.ts";
import { kgOf } from "../workflows/weight.ts";
import { unitWritten } from "./draft.ts";
import type { Checked } from "./weight-check.ts";

/** A question the reader asked: the ask kinds of a checked action. */
export type Ask = Extract<Checked, { do: "ask" }>;

/** The yes of a body, change or removal is its first choice; any other choice is a no. */
const YES = 0;

/** One number alone, with or without a kilogram word: "72", "72.0", "72 kg". */
const ONE_KG = /^(\d+(?:\.\d+)?)\s*(?:kgs?|kilos?|kilograms?)?$/;

/** One word alone, which is a unit word when it is one: "lb", "kg". */
const ONE_WORD = /^[a-z]+$/;

/** Whitespace collapsed and lower-cased, so an answer matches a choice written in other capitals or spacing. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The buttons of a question, in order. */
export function choicesOf(ask: Ask): string[] {
	switch (ask.kind) {
		case "body":
		case "change":
		case "remove":
		case "day":
			return [CONFIG.weight.yesLabel, CONFIG.weight.noLabel];
		case "unit":
			return [`${ask.value} kg`, `${ask.value} lb`];
		case "which":
			return [...ask.kgs.map((kg) => `${formatKg(kg)} kg`), CONFIG.weight.neitherLabel];
	}
}

/**
 * The index of the choice your answer is, or -1. An answer equal to a choice (ignoring case and spacing) is that choice. Otherwise a
 * which takes the option whose kilograms the answer is, when it is one number alone (within 0.05), and a unit takes the kg or lb when
 * the answer is one unit word alone. Any other text is a comment, not a choice.
 */
function indexOf(ask: Ask, answer: string, choices: readonly string[]): number {
	const wanted = normal(answer);
	const exact = choices.findIndex((choice) => normal(choice) === wanted);
	if (exact >= 0) return exact;
	if (ask.kind === "which") {
		const match = ONE_KG.exec(wanted);
		if (match === null) return -1;
		const value = Number(match[1]);
		return ask.kgs.findIndex((kg) => Math.abs(value - kg) <= 0.05);
	}
	if (ask.kind === "unit" && ONE_WORD.test(wanted)) {
		const unit = unitWritten(wanted);
		return unit === undefined ? -1 : unit === "kg" ? 0 : 1;
	}
	return -1;
}

/** The answer to a which: its kilograms, or answered no when it is neither (the last choice). */
function whichOf(ask: Extract<Ask, { kind: "which" }>, index: number): Checked {
	const kg = ask.kgs[index];
	return kg === undefined ? { do: "none", why: "answered_no" } : { do: "log", kg };
}

/** The answer to a unit: the value in the chosen unit, logged only when it is in the plausible range. */
function unitOf(ask: Extract<Ask, { kind: "unit" }>, index: number, range: readonly [number, number]): Checked {
	const kg = kgOf(ask.value, index === YES ? "kg" : "lb");
	return kg >= range[0] && kg <= range[1] ? { do: "log", kg } : { do: "none", why: "out_of_range" };
}

/** What a chosen index does for a question that has a choice. Anything but a yes is answered no. */
function actionOf(ask: Ask, index: number, range: readonly [number, number]): Checked {
	if (ask.kind === "unit") return unitOf(ask, index, range);
	if (ask.kind === "which") return whichOf(ask, index);
	if (index !== YES) return { do: "none", why: "answered_no" };
	// A day code could not read is asked about with the kilograms: a yes logs them at the message's time (ticket 53).
	if (ask.kind === "day") return { do: "log", kg: ask.kg };
	// A question about a weight on a past day keeps its time, so a yes stores the weight on that day (ticket 53).
	if (ask.kind === "body") return ask.at === undefined ? { do: "log", kg: ask.kg } : { do: "log", kg: ask.kg, at: ask.at };
	if (ask.kind === "change") return ask.at === undefined ? { do: "change", record: ask.record, kg: ask.kg } : { do: "change", record: ask.record, kg: ask.kg, at: ask.at };
	return { do: "remove", record: ask.record };
}

/**
 * What your answer to a question does, as one checked action. No answer (the deadline came first) is a none. Text that is no choice
 * is your comment on the question, a none: the answer step reads it again with the message. A yes writes what the question asked, a
 * no or neither is answered no. A unit's kilograms are logged only when they are in the plausible range.
 */
export function answerOf(ask: Ask, answer: string | undefined, range: readonly [number, number]): Checked {
	if (answer === undefined) return { do: "none", why: "no_answer" };
	const index = indexOf(ask, answer, choicesOf(ask));
	if (index < 0) return { do: "none", why: "comment" };
	return actionOf(ask, index, range);
}
