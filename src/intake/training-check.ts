/**
 * Code's check of each action the local model reads from a message about training (ticket 17). An action's quote must be in your
 * message or its words, and every number must be written in the quote. An exercise or a sport must be a word code knows, a time must
 * parse, and each value must be plausible (config: training.reader.plausible). Code's hints (training-hints.ts) win over the model's
 * numbers: a number that differs is named in `corrected` (training-log.ts). A distance with no unit code can read asks for one.
 * Logs of one message on the same day are one training when they are strength (their sets together, in order): the first stands and
 * the later ones merge into it. A cardio log is its own training. This file is pure.
 */
import { CONFIG } from "../config.ts";
import { localDay } from "../core/day.ts";
import { dayOf, dayWordsOf, instantAt } from "../core/past-day.ts";
import { numbersIn } from "../workflows/reply.ts";
import { foodHints } from "./food-hints.ts";
import { secondsOf, type TrainingHint, trainingHints } from "./training-hints.ts";
import { cardioLog, cleanAmount, hintOf, kmOf, type Log, ownHints, setsUsed, strengthLog } from "./training-log.ts";
import type { TrainingModelAction } from "./training-schema.ts";

export type { Log, LoggedSet } from "./training-log.ts";

/** Why an action is none: the model said so, or a check failed. The op writes it in the log: `training.none.<why>`. */
export type TrainingNoneWhy =
	| "model_none"
	| "quote_not_yours"
	| "number_not_yours"
	| "exercise_not_in_quote"
	| "no_sport"
	| "bad_time"
	| "implausible"
	| "bad_unit"
	| "no_record"
	| "bad_field"
	| "day_not_yours"
	| "no_reading";

/** A training shown to the model: its task, when it was done, its sport, and its exercises. */
export interface ShownTraining {
	task: string;
	at: string;
	sport: string;
	exercises: string[];
}

/** What the facts give code: your message and the part's words, the trainings shown (by number), and when and where you sent it. */
export interface TrainingFacts {
	message: string;
	words: string;
	trainings: Record<number, ShownTraining>;
	sentAt: string;
	zone: string | undefined;
}

/** The values a change can set: reps, kilograms, distance in km, time in minutes, heart rate. */
export type Field = "reps" | "kg" | "distance" | "time" | "hr";

/** A checked action: a none, a question (an ask), a log, a change of a shown training, or a removal of one. */
export type TrainingChecked =
	| { do: "none"; why: TrainingNoneWhy }
	| { do: "ask"; ask: "unit"; amount: number; sport: string; words: string; base: Log }
	| Log
	| { do: "change"; record: number; field: Field; value: number; words: string; unsure: boolean }
	| { do: "remove"; record: number; unsure: boolean };

type Stop = { do: "none"; why: TrainingNoneWhy };
type Day = { at?: string; badDay: boolean; day?: string };

const RANGE: Record<Field, keyof typeof CONFIG.training.reader.plausible> = { reps: "reps", kg: "kg", distance: "km", time: "minutes", hr: "hr" };
const PLAUSIBLE = CONFIG.training.reader.plausible;
const SPORT_OF = new Map<string, string>();
for (const [sport, words] of Object.entries(CONFIG.training.sports)) {
	for (const word of words) SPORT_OF.set(word, sport);
}

/** Whitespace collapsed and lower-cased, so a quote matches the words it was copied from. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** True when the text is in your whole message or in the part's words. An empty text is in neither. */
function isYours(text: string, facts: TrainingFacts): boolean {
	const wanted = normal(text);
	return wanted !== "" && [facts.message, facts.words].some((source) => normal(source).includes(wanted));
}

/** The amounts written in a quote: digits, and the number words code reads. */
function writtenAmounts(quote: string): number[] {
	return [...numbersIn(quote), ...foodHints(quote).map((hint) => hint.amount)];
}

/** True when every given number (cleaned; a missing or zero one is no number) is written in the quote. */
function allWritten(values: Array<number | undefined>, quote: string): boolean {
	const written = writtenAmounts(quote);
	return values.every((value) => {
		const amount = cleanAmount(value);
		return amount === undefined || written.includes(amount);
	});
}

/** True when the value is in its plausible range from config. */
function plausible(name: keyof typeof PLAUSIBLE, value: number): boolean {
	const [low = Number.NEGATIVE_INFINITY, high = Number.POSITIVE_INFINITY] = PLAUSIBLE[name];
	return value >= low && value <= high;
}

/** The sport of a sport word from config, or undefined when config has no such word. */
function sportOf(word: string | undefined): string | undefined {
	return word === undefined ? undefined : SPORT_OF.get(word.trim().toLowerCase());
}

/** The day of a log, as food's: the message's own day (none), a past day's time, or a bad day with its words. */
function dayOfLog(action: TrainingModelAction, facts: TrainingFacts): Stop | Day {
	const words = dayWordsOf(action.day ?? "");
	if (words === "") return { badDay: false };
	if (!isYours(words, facts)) return { do: "none", why: "day_not_yours" };
	const day = dayOf(words, facts.sentAt, facts.zone);
	if ("why" in day) return { badDay: true, day: words };
	if (day.day === localDay(facts.sentAt, facts.zone)) return { badDay: false };
	return { badDay: false, at: instantAt(day.day, CONFIG.weight.pastTime, facts.zone) };
}

/** The numbers of a log, all of them, for the written-in-the-quote check. The model's heart rate is not one: only code's reading of the words is. */
function numbersOf(action: TrainingModelAction): Array<number | undefined> {
	const time = action.time === undefined ? [] : numbersIn(action.time);
	return [...(action.reps ?? []), setsUsed(action), action.kg, action.distance, ...time];
}

/** True when a value is in its range from config, and is a whole number when the database keeps it as one. */
function inRange(name: keyof typeof PLAUSIBLE, value: number | undefined, whole: boolean): boolean {
	return value === undefined || (plausible(name, value) && (!whole || Number.isInteger(value)));
}

/** The values of a built log are plausible: each rep, set, load, distance and heart rate in its range, a hold in seconds, a cardio time in minutes. */
function plausibleValues(log: Log): boolean {
	const sets = log.sets;
	const setsOk = sets.every((set) => inRange("reps", set.reps, true) && inRange("kg", set.kg, false));
	const holdsOk = sets.every((set) => set.seconds === undefined || (Number.isInteger(set.seconds) && set.seconds >= 1 && set.seconds <= (PLAUSIBLE.minutes[1] ?? 0) * 60));
	const cardioOk = log.seconds === undefined || (Number.isInteger(log.seconds) && plausible("minutes", log.seconds / 60));
	const countOk = sets.length === 0 || inRange("sets", sets.length, true);
	return setsOk && holdsOk && cardioOk && countOk && inRange("km", log.distanceKm, false) && inRange("hr", log.hr, true);
}

/** The exercise and the sport code reads from a quote: one exercise hint or one sport hint, and neither when there are two or none (U). */
function readKind(quote: string): { exercise: string; sport: string } | Stop {
	const hints = trainingHints(quote);
	const exercises = hints.flatMap((hint) => (hint.kind === "exercise" ? [hint.name] : []));
	const sports = hints.flatMap((hint) => (hint.kind === "sport" && hint.sport !== "" ? [hint.sport] : []));
	if (exercises.length + sports.length !== 1) return { do: "none", why: "no_sport" };
	const [exercise] = exercises;
	return exercise !== undefined ? { exercise, sport: "" } : { exercise: "", sport: sports[0] ?? "" };
}

/** The exercise and the sport of a log: an exercise makes it strength (sport ""), else a sport word from config. When the model gave neither, code reads the quote (ticket 17, eval part 2). */
function kindOf(action: TrainingModelAction): { exercise: string; sport: string } | Stop {
	const exercise = action.exercise?.trim() ?? "";
	if (exercise !== "") return { exercise, sport: "" };
	const word = action.sport?.trim() ?? "";
	if (word === "") return readKind(action.quote);
	const sport = sportOf(word);
	return sport === undefined ? { do: "none", why: "no_sport" } : { exercise, sport };
}

/** The first check of a log's words that fails, as its reason: the exercise and the numbers in the quote, and a time that parses. */
function inputStop(action: TrainingModelAction, exercise: string): TrainingNoneWhy | undefined {
	if (exercise !== "" && !normal(action.quote).includes(normal(exercise))) return "exercise_not_in_quote";
	if (!allWritten(numbersOf(action), action.quote)) return "number_not_yours";
	if (action.time !== undefined && secondsOf(action.time) === undefined) return "bad_time";
	return undefined;
}

/** The distance a log gives: its number in km, and the number to ask about when the words give no unit. */
function distanceOf(action: TrainingModelAction, hints: TrainingHint[]): { km?: number; ask?: number } | Stop {
	if (action.distance === undefined) return {};
	const amount = cleanAmount(action.distance);
	if (amount === undefined) return {};
	const unit = action.distanceUnit?.trim().toLowerCase() || undefined;
	if (unit !== undefined) {
		const km = kmOf(amount, unit);
		return km === undefined ? { do: "none", why: "bad_unit" } : { km };
	}
	const read = hintOf(hints, "distance");
	const km = read === undefined ? undefined : kmOf(read.amount, read.unit);
	return km === undefined ? { ask: amount } : { km };
}

/** A log: one training, checked and built as strength (its sets) or cardio (its distance, time and heart rate). */
function logOf(action: TrainingModelAction, facts: TrainingFacts): TrainingChecked {
	const kind = kindOf(action);
	if ("do" in kind) return kind;
	const why = inputStop(action, kind.exercise);
	if (why !== undefined) return { do: "none", why };
	const seconds = action.time === undefined ? undefined : secondsOf(action.time);
	const day = dayOfLog(action, facts);
	if ("do" in day) return day;
	const hints = ownHints(action.quote, kind.exercise, kind.sport);
	const distance = distanceOf(action, hints);
	if ("do" in distance) return distance;
	if (distance.ask !== undefined) {
		const base = cardioLog(action, hints, undefined, seconds, kind.sport, day);
		return { do: "ask", ask: "unit", amount: distance.ask, sport: kind.sport, words: action.quote, base };
	}
	const built =
		kind.exercise !== ""
			? strengthLog(action, kind.exercise, hints, day)
			: cardioLog(action, hints, distance.km, seconds, kind.sport, day);
	return plausibleValues(built) ? built : { do: "none", why: "implausible" };
}

/** A change of a shown training: its record, a field of the five, and a value written in the quote and plausible. */
function changeOf(action: TrainingModelAction, facts: TrainingFacts): TrainingChecked {
	if (action.record === undefined || facts.trainings[action.record] === undefined) return { do: "none", why: "no_record" };
	const field = (Object.keys(RANGE) as Field[]).find((name) => name === action.field);
	if (field === undefined) return { do: "none", why: "bad_field" };
	const value = cleanAmount(action.value);
	if (value === undefined || !writtenAmounts(action.quote).includes(value)) return { do: "none", why: "number_not_yours" };
	if (!plausible(RANGE[field], value)) return { do: "none", why: "implausible" };
	return { do: "change", record: action.record, field, value, words: action.quote, unsure: action.sure === false };
}

/** A felt that is not in your words is dropped from its log, and the log says so in `corrected`. */
function feltChecked(item: TrainingChecked, facts: TrainingFacts): TrainingChecked {
	if (item.do !== "log" || item.felt === undefined || isYours(item.felt, facts)) return item;
	const { felt: _felt, ...rest } = item;
	return { ...rest, corrected: [...item.corrected, "felt_not_yours"] };
}

/** Checks one action on its own: the none, the quote, and then the checks of its kind. */
function checkOne(action: TrainingModelAction, facts: TrainingFacts): TrainingChecked {
	if (action.action === "none") return { do: "none", why: "model_none" };
	if (!isYours(action.quote, facts)) return { do: "none", why: "quote_not_yours" };
	if (action.action === "log") return feltChecked(logOf(action, facts), facts);
	if (action.action === "change") return changeOf(action, facts);
	if (action.record === undefined || facts.trainings[action.record] === undefined) return { do: "none", why: "no_record" };
	return { do: "remove", record: action.record, unsure: action.sure === false };
}

/** The day group of a log: its time, "now" for the message's own day, or "bad" for a day code cannot read. */
function dayGroupOf(item: Log): string {
	if (item.badDay) return "bad";
	return item.at ?? "now";
}

/** The felt of a merged training: each exercise's felt with its name, in order. A single log keeps its felt as it is. */
function mergedFelt(logs: readonly Log[]): string | undefined {
	const [firstFelt] = logs.map((log) => log.felt);
	if (firstFelt !== undefined && logs.every((log) => log.felt === firstFelt)) return firstFelt;
	const pieces = logs.flatMap((log) => (log.felt === undefined ? [] : [logs.length > 1 ? `${log.sets[0]?.exercise ?? ""}: ${log.felt}` : log.felt]));
	return pieces.length === 0 ? undefined : pieces.join("; ");
}

/** The strength logs of one day as one training: their sets together, in order, unsure when any is, and each felt with its name. */
function mergeLogs(logs: readonly Log[]): Log {
	const [first, ...rest] = logs;
	if (first === undefined) throw new Error("mergeLogs: no logs");
	if (rest.length === 0) return first;
	const words = logs.reduce((text, log) => (text.includes(log.words) ? text : `${text}; ${log.words}`), first.words);
	const felt = mergedFelt(logs);
	const { felt: _felt, ...base } = first;
	return {
		...base,
		sets: logs.flatMap((log) => log.sets),
		unsure: logs.some((log) => log.unsure),
		corrected: [...new Set(logs.flatMap((log) => log.corrected))],
		words,
		...(felt === undefined ? {} : { felt }),
	};
}

/** Checks every action of the model, in order. Strength logs of one day merge into the first of them. */
export function checkTrainingActions(actions: readonly TrainingModelAction[], facts: TrainingFacts): TrainingChecked[] {
	const out: Array<TrainingChecked | Log[]> = [];
	const strength = new Map<string, Log[]>();
	for (const action of actions) {
		const item = checkOne(action, facts);
		if (item.do === "log" && item.sport === "strength") {
			const group = dayGroupOf(item);
			const logs = strength.get(group);
			if (logs !== undefined) {
				logs.push(item);
				continue;
			}
			const created = [item];
			strength.set(group, created);
			out.push(created);
			continue;
		}
		out.push(item);
	}
	return out.map((entry) => (Array.isArray(entry) ? mergeLogs(entry) : entry));
}
