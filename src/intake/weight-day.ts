/**
 * The day check of a weight action (ticket 53): a log or change that carries the words of its day. The words must be yours (in
 * your message or the part's words), or the day was invented. A day code reads gives the action its time: the day at the configured
 * time (config weight.pastTime). A day code cannot read, or that is in the future or too old, is asked about. This file is pure.
 */
import { CONFIG } from "../config.ts";
import { localDay } from "../core/day.ts";
import { dayOf, dayWordsOf, instantAt } from "../core/past-day.ts";
import type { CheckFacts, Checked } from "./weight-check.ts";
import type { ModelAction } from "./weight-schema.ts";

/** Lower-cased, whitespace collapsed: the same comparison a quote gets. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** True when the day words are in your whole message or in the part's words. */
function dayWordsAreYours(words: string, facts: CheckFacts): boolean {
	return [facts.message, facts.words].some((text) => normal(text).includes(normal(words)));
}

/** A write with a day: a log or a change, or a question about one the model is unsure of. */
type Dated = Extract<Checked, { do: "log" | "change" } | { do: "ask"; kind: "body" | "change" }>;

/** True for an item a day applies to. */
function dated(item: Checked): item is Dated {
	return item.do === "log" || item.do === "change" || (item.do === "ask" && (item.kind === "body" || item.kind === "change"));
}

/**
 * The checked action with its day applied. A log or change whose day words are not yours is none. A log with a day code cannot read
 * is asked about its day; a change is asked about as a change, with no day. A day that is the message's own keeps the action as it
 * is; any other day sets the action's time. A question about a log or a change the model is unsure of keeps the day too, so a yes
 * stores the weight on that day (ticket 53).
 */
export function withDay(item: Checked, action: ModelAction, facts: CheckFacts): Checked {
	const words = dayWordsOf(action.day ?? "");
	if (words === "") return item;
	if (!dayWordsAreYours(words, facts)) return { do: "none", why: "day_not_yours" };
	if (!dated(item)) return item;
	const day = dayOf(words, facts.sentAt, facts.zone);
	if ("why" in day) {
		return "record" in item ? { do: "ask", kind: "change", record: item.record, kg: item.kg, why: "bad_day" } : { do: "ask", kind: "day", kg: item.kg, words, why: "bad_day" };
	}
	if (day.day === localDay(facts.sentAt, facts.zone)) return item;
	return { ...item, at: instantAt(day.day, CONFIG.weight.pastTime, facts.zone) };
}
