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

/** A set of parts is usable when it has parts, and an answer part is only there while a question is open. */
function usable(parts: readonly Part[], questionOpen: boolean): string | undefined {
	if (parts.length === 0) return "no parts";
	if (!questionOpen && parts.some((part) => part.kind === "answer")) return "an answer with no open question";
	return undefined;
}

/** The verdict on a router's answer. `questionOpen` is true when a question is open in the chat. */
export function verdictOf(route: Route, questionOpen: boolean): Verdict {
	if (route.sure) {
		const why = usable(route.parts, questionOpen);
		return why === undefined ? { status: "split", parts: route.parts } : failed(why);
	}
	const alternatives = route.alternatives;
	if (alternatives.length !== CONFIG.intake.choices) return failed("not two alternatives");
	for (const alternative of alternatives) {
		const why = usable(alternative.parts, questionOpen);
		if (why !== undefined) return failed(why);
	}
	return { status: "ask", labels: alternatives.map((alternative) => alternative.label), readings: alternatives.map((alternative) => alternative.parts) };
}

/** Whitespace collapsed and lower-cased, so a part's words match the message they were copied from. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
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
