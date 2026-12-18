/**
 * Code's check of the router's answer (ADR 35). A sure answer is split into its parts; a not-sure answer gives its two alternatives as
 * buttons. A part that answers a question is only allowed while a question is open, and a weight part's words are the part's own
 * words when they are in the message, or else the whole message. This file is pure.
 */
import { CONFIG } from "../config.ts";
import type { Part, Route } from "./reading-schema.ts";

export type Verdict =
	| { status: "split"; parts: Part[] }
	| { status: "ask"; labels: string[]; readings: Part[][] }
	| { status: "failed"; reason: string };

function failed(reason: string): Verdict {
	return { status: "failed", reason };
}

/** Whitespace collapsed and lower-cased, so a part's words match the message they were copied from. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** A part is copied when its words are not empty and are in the message (case and spacing aside). */
function copied(part: Part, message: string): boolean {
	const words = normal(part.text);
	return words !== "" && normal(message).includes(words);
}

/** Parts with the same kind and the same words are kept once, the first. */
function unique(parts: readonly Part[]): Part[] {
	const seen = new Set<string>();
	return parts.filter((part) => {
		const key = `${part.kind}\u0000${normal(part.text)}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/** A set of parts is usable when it has parts, and an answer part is only there while a question is open. */
function usable(parts: readonly Part[], questionOpen: boolean): string | undefined {
	if (parts.length === 0) return "no parts";
	if (!questionOpen && parts.some((part) => part.kind === "answer")) return "an answer with no open question";
	return undefined;
}

/** The same reading: the same set of kind and words, in any order. */
function sameReading(a: readonly Part[], b: readonly Part[]): boolean {
	const keys = (parts: readonly Part[]) => new Set(parts.map((part) => `${part.kind}\u0000${normal(part.text)}`));
	const left = keys(a);
	const right = keys(b);
	return left.size === right.size && [...left].every((key) => right.has(key));
}

/** One reading of an unsure answer: its label, and its parts. */
interface Reading {
	label: string;
	parts: Part[];
}

/** A label made from a reading's parts, for two alternatives that have the same label. */
function labelOf(parts: readonly Part[]): string {
	return parts.map((part) => `${part.kind}: ${part.text}`).join(" + ").slice(0, LABEL_CHARS);
}

const LABEL_CHARS = 60;

/** A sure answer: its parts, with the ones copied from the message if any are, without duplicates. */
function sureVerdict(route: Route, questionOpen: boolean, message: string): Verdict {
	const copies = route.parts.filter((part) => copied(part, message));
	const parts = unique(copies.length > 0 ? copies : route.parts);
	const why = usable(parts, questionOpen);
	return why === undefined ? { status: "split", parts } : failed(why);
}

/** A not-sure answer, read: the alternatives copied from the message, each with no duplicate parts. */
function copiedReadings(route: Route, message: string): Reading[] {
	return (route.alternatives ?? [])
		.map((alternative) => ({ label: alternative.label, parts: unique(alternative.parts) }))
		.filter((alternative) => alternative.parts.length > 0 && alternative.parts.every((part) => copied(part, message)));
}

/** Two readings left: the same reading splits, the different ones ask, with labels made from parts when the labels are the same. */
function twoReadings(first: Reading, second: Reading): Verdict {
	if (sameReading(first.parts, second.parts)) return { status: "split", parts: first.parts };
	const labels =
		normal(first.label) === normal(second.label) ? [labelOf(first.parts), labelOf(second.parts)] : [first.label, second.label];
	return { status: "ask", labels, readings: [first.parts, second.parts] };
}

/** An unsure answer: exactly two alternatives from the model, of which the copied ones are the readings. */
function unsureVerdict(route: Route, questionOpen: boolean, message: string): Verdict {
	if ((route.alternatives ?? []).length !== CONFIG.intake.choices) return failed("not two alternatives");
	const readings = copiedReadings(route, message);
	if (readings.length === 0) return failed("no alternative copied from the message");
	for (const reading of readings) {
		const why = usable(reading.parts, questionOpen);
		if (why !== undefined) return failed(why);
	}
	const [first, second] = readings;
	if (second === undefined || first === undefined) return { status: "split", parts: first?.parts ?? [] };
	return twoReadings(first, second);
}

/**
 * The verdict on a router's answer. `questionOpen` is true when a question is open in the chat. `message` is the text the router read:
 * a part is only trusted when its words are in it.
 */
export function verdictOf(route: Route, questionOpen: boolean, message: string): Verdict {
	return route.sure ? sureVerdict(route, questionOpen, message) : unsureVerdict(route, questionOpen, message);
}

/**
 * The words a weight reader is given: the part's text when it is in the message (case and spacing aside), else the whole message.
 * A part whose text is not in the message is not trusted to be the weight's own words, so the reader sees all of it.
 */
export function wordsOf(message: string, partText: string): string {
	const part = normal(partText);
	if (part === "") return message;
	return normal(message).includes(part) ? partText : message;
}
