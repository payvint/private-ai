/**
 * What code reads in a training message (ticket 17): the exercises with their sets, the loads, the sport, the distance, the time and
 * the heart rate, each with the words it was read from. Code hands these to the training reader as hints; a number no unit places is
 * a hint with unit "unknown", which the check turns into a question. Readers take their spans out of the text one by one, so one
 * span is read once. This file is pure.
 */
import { CONFIG } from "../../../config.ts";
import { singular } from "../../food/nutrition/rank.ts";

/** One thing code read in the words. An exercise has its name, its reps (none for a hold), and its load and hold when there are any; a count of holds is `holds`. */
export type TrainingHint =
	| { kind: "exercise"; name: string; reps: number[]; kg?: number; seconds?: number; holds?: number; words: string }
	| { kind: "sport"; sport: string; words: string }
	| { kind: "distance"; amount: number; unit: string; words: string }
	| { kind: "time"; seconds: number; words: string }
	| { kind: "hr"; hr: number; words: string }
	| { kind: "number"; amount: number; unit: "unknown"; words: string };

/** A hint with the place it was read at, so the hints come back in the order of the words. */
interface Found {
	start: number;
	hint: TrainingHint;
}

/** The words, escaped, as one alternation: longer words first, and a space in a word matches any spaces. */
function alternatives(words: readonly string[]): string {
	return [...words]
		.sort((a, b) => b.length - a.length)
		.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"))
		.join("|");
}

const NUMBER = "\\d+(?:[.,]\\d+)?";
const HR_WORDS = alternatives(CONFIG.training.hrWords);
const DISTANCE_UNITS = alternatives(Object.keys(CONFIG.training.distanceUnits));
const WEIGHT_UNITS = alternatives(Object.keys(CONFIG.training.weightUnits));
const SPORT_OF = new Map<string, string>();
for (const [sport, words] of Object.entries(CONFIG.training.sports)) {
	for (const word of words) SPORT_OF.set(word, sport);
}

const COLON = /(\d{1,2}):(\d{2})(?::(\d{2}))?/g;
// "1h30", "1 h 30 min", "2 hours": the hours, then the minutes with a unit, or the minutes stuck to the h.
const HOURS = /(\d+)\s*(?:hours?|hrs?|h)(?![\p{L}])(?:\s*(\d+)\s*(?:minutes?|mins?|m)(?![\p{L}])|(\d+)(?![\p{L}\d.,]))?/giu;
const MINUTES = new RegExp(`(${NUMBER})\\s*(?:minutes?|mins?)(?![\\p{L}])`, "giu");
const SECONDS = /(\d+)\s*(?:seconds?|secs?|s)(?![\p{L}])/giu;
const HR_AFTER = new RegExp(`(\\d+)\\s*(?:${HR_WORDS})(?![\\p{L}])`, "giu");
const HR_BEFORE = new RegExp(`(?<![\\p{L}])(?:${HR_WORDS})(?![\\p{L}])\\s*:?\\s*(\\d+)`, "giu");
const DISTANCE = new RegExp(`(${NUMBER})\\s*(${DISTANCE_UNITS})(?![\\p{L}])`, "giu");
const WEIGHT = new RegExp(`(${NUMBER})\\s*(${WEIGHT_UNITS})(?![\\p{L}])`, "giu");
const SETS = /(\d+)\s*[x×*]\s*(\d+)(?!\d)/giu;
// "10 * 15 sec" and "3 x 60 s": a count of holds, each of that many seconds. Read before the seconds, so the count is not lost.
const HOLDS = /(\d+)\s*[x×*]\s*(\d+)\s*(?:seconds?|secs?|s)(?![\p{L}])/giu;
const LIST = /\d+(?:\s*,\s*\d+)+/g;
const SPORT = new RegExp(`(?<![\\p{L}])(${alternatives([...SPORT_OF.keys()])})(?![\\p{L}])`, "giu");
const ANY_NUMBER = new RegExp(NUMBER, "g");
/** Words separate training clauses: "pull ups 10 and ran 5 km" is two. */
const SEPARATOR = /;|\n|\+|&|\band\b|\bthen\b|\bplus\b/giu;

function num(text: string): number {
	return Number(text.replace(",", "."));
}

/** The seconds a time reads as, from the first time in the text (its minutes and seconds, its hours, or its seconds): undefined when there is none. */
export function secondsOf(text: string): number | undefined {
	const clocks: Array<[RegExp, (match: RegExpMatchArray) => number]> = [
		[COLON, (match) => (match[3] === undefined ? Number(match[1]) * 60 + Number(match[2]) : Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]))],
		[HOURS, (match) => Number(match[1]) * 3600 + Number(match[2] ?? match[3] ?? 0) * 60],
		[MINUTES, (match) => num(match[1] ?? "") * 60],
		[SECONDS, (match) => num(match[1] ?? "")],
	];
	let best: { index: number; seconds: number } | undefined;
	for (const [pattern, secondsIn] of clocks) {
		const match = text.matchAll(pattern).next().value;
		if (match === undefined) continue;
		const index = match.index ?? 0;
		if (best === undefined || index < best.index) best = { index, seconds: secondsIn(match) };
	}
	return best?.seconds;
}

/** The text is cut into clauses at the separators, each with the place it starts. */
function clausesOf(text: string): Array<{ text: string; start: number }> {
	const clauses: Array<{ text: string; start: number }> = [];
	let start = 0;
	for (const match of text.matchAll(SEPARATOR)) {
		const at = match.index ?? 0;
		clauses.push({ text: text.slice(start, at), start });
		start = at + match[0].length;
	}
	clauses.push({ text: text.slice(start), start });
	return clauses;
}

/** A clause's text, with each span a reader has taken blanked out, so no reader sees a span twice. */
class Scan {
	rest: string;
	readonly found: Found[] = [];
	readonly offset: number;

	constructor(raw: string, offset: number) {
		this.rest = raw;
		this.offset = offset;
	}

	/** Takes every match of the pattern: `make` gives its hint (or none), and the span is blanked either way. */
	take(pattern: RegExp, make: (match: RegExpMatchArray) => TrainingHint | undefined): void {
		for (const match of this.rest.matchAll(pattern)) {
			const start = match.index ?? 0;
			const hint = make(match);
			if (hint !== undefined) this.found.push({ start: start + this.offset, hint });
			this.rest = this.rest.slice(0, start) + " ".repeat(match[0].length) + this.rest.slice(start + match[0].length);
		}
	}
}

/** The place a match sits at in the clause. Blanking keeps every position, so the index is the one in the raw text. */
function spanOf(match: RegExpMatchArray): { start: number; end: number } {
	const start = match.index ?? 0;
	return { start, end: start + match[0].length };
}

/** The exercise's name: the letters before its first number, or else after its last set, load or hold. */
function nameOf(raw: string, marks: Array<{ start: number; end: number }>): string | undefined {
	const firstDigit = raw.search(/\d/);
	const before = firstDigit < 0 ? raw : raw.slice(0, firstDigit);
	const lastEnd = marks.reduce((end, mark) => Math.max(end, mark.end), 0);
	const letters = /\p{L}[\p{L}'\s-]*/u;
	const name = letters.exec(before)?.[0] ?? letters.exec(raw.slice(lastEnd))?.[0];
	const trimmed = name?.trim() ?? "";
	return trimmed === "" ? undefined : trimmed;
}

/** The hints of one clause: time, heart rate, distance, load, sets, sport, the exercise, and the numbers no unit places. */
function clauseHints(raw: string, offset: number): Found[] {
	const scan = new Scan(raw, offset);
	const marks: Array<{ start: number; end: number }> = [];
	const loads: number[] = [];
	let sets: number[] | undefined;
	let hold: number | undefined;
	let holds: number | undefined;
	const timeOf = (match: RegExpMatchArray): TrainingHint | undefined => {
		const seconds = secondsOf(match[0]);
		return seconds === undefined ? undefined : { kind: "time", seconds, words: match[0] };
	};
	scan.take(COLON, timeOf);
	scan.take(HOURS, timeOf);
	scan.take(MINUTES, timeOf);
	scan.take(HOLDS, (match) => {
		hold ??= num(match[2] ?? "");
		holds ??= num(match[1] ?? "");
		marks.push(spanOf(match));
		return undefined;
	});
	scan.take(SECONDS, (match) => {
		hold ??= num(match[1] ?? "");
		marks.push(spanOf(match));
		return undefined;
	});
	const heartRate = (match: RegExpMatchArray): TrainingHint => ({ kind: "hr", hr: num(match[1] ?? ""), words: match[0] });
	scan.take(HR_AFTER, heartRate);
	scan.take(HR_BEFORE, heartRate);
	scan.take(DISTANCE, (match) => ({ kind: "distance", amount: num(match[1] ?? ""), unit: (match[2] ?? "").toLowerCase(), words: match[0] }));
	scan.take(WEIGHT, (match) => {
		const factor = (CONFIG.training.weightUnits as Record<string, number>)[(match[2] ?? "").toLowerCase()] ?? 1;
		// A load is not a boundary of the name: "3x8 squats 100 kg" is squats.
		loads.push(num(match[1] ?? "") * factor);
		return undefined;
	});
	scan.take(SETS, (match) => {
		sets ??= Array.from({ length: num(match[1] ?? "") }, () => num(match[2] ?? ""));
		marks.push(spanOf(match));
		return undefined;
	});
	scan.take(LIST, (match) => {
		sets ??= match[0].split(",").map((part) => Number(part));
		marks.push(spanOf(match));
		return undefined;
	});
	scan.take(SPORT, (match) => ({ kind: "sport", sport: SPORT_OF.get(match[1]?.toLowerCase() ?? "") ?? "", words: match[0] }));
	const name = nameOf(raw, marks);
	// A load on its own is not a lift: "I weigh 80 kg" must not become one. An exercise needs sets or a hold.
	if (name !== undefined && (sets !== undefined || hold !== undefined)) {
		const kg = loads[0];
		scan.found.push({
			start: offset,
			hint: {
				kind: "exercise",
				name,
				reps: sets ?? [],
				...(kg === undefined ? {} : { kg }),
				...(hold === undefined ? {} : { seconds: hold }),
				...(hold === undefined || holds === undefined ? {} : { holds }),
				words: raw.trim(),
			},
		});
	}
	scan.take(ANY_NUMBER, (match) => ({ kind: "number", amount: num(match[0]), unit: "unknown", words: match[0] }));
	return scan.found;
}

/** The key of an exercise: its letters and digits, lower case, a plural made singular. "pull ups", "Pull-ups" and "pullups" share it. */
export function exerciseKey(name: string): string {
	return singular(name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""));
}

/** The hints of each clause, in order: a clause is the words between two separators, and holds only its own hints. */
export function clauseHintsOf(text: string): TrainingHint[][] {
	return clausesOf(text).map((clause) =>
		clauseHints(clause.text, clause.start)
			.sort((a, b) => a.start - b.start)
			.map((found) => found.hint),
	);
}

/** Every hint in the text, in order, each with the words it was read from. */
export function trainingHints(text: string): TrainingHint[] {
	const found: Found[] = [];
	for (const clause of clausesOf(text)) found.push(...clauseHints(clause.text, clause.start));
	return found.sort((a, b) => a.start - b.start).map((item) => item.hint);
}
