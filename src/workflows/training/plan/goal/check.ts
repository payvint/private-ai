/**
 * Code's check of the goal the local model reads from `/profile goal` (ticket 18). Your words must hold the quote, and each number
 * the model gave must be one of your numbers. The race comes from your words (the longest race name in config first), or from a
 * distance written with a unit. A time such as "1:45" has two readings (1 h 45 min, or 1 min 45 s): code takes the one whose pace
 * for the distance is in the pace range, and asks which when both or neither are. An unsure goal, or a time question, asks first.
 * This file is pure: the zone and the sent time come in as arguments.
 */
import { CONFIG } from "../../../../config.ts";
import { futureDayOf } from "../../../../core/past-day.ts";
import { numbersIn, numbersOutside } from "../../../core/reply.ts";
import type { Goal } from "./format.ts";
import { secondsOf } from "../../log/hints.ts";

/** The fields the model gives for a goal, as the schema asks (ops read them as they are). */
export interface GoalFields {
	race?: string;
	distance?: number;
	distanceUnit?: string;
	time?: string;
	day?: string;
	quote: string;
	sure: boolean;
}

/** Why a goal is not set: the reading is missing, a quote or number is not in your words, or no race, time or day code can read. */
export type GoalNoneWhy = "no_reading" | "quote_not_yours" | "number_not_yours" | "no_race" | "bad_time" | "bad_day";

/** What the check decides: show your goal (no words), none, a goal to store, a goal that asks you first, or a time that asks which. */
export type GoalChecked =
	| { do: "show" }
	| { do: "none"; why: GoalNoneWhy }
	| { do: "store"; goal: Goal }
	| { do: "ask"; ask: "sure"; goal: Goal }
	| { do: "ask"; ask: "time"; goal: Goal; options: [number, number] };

const GOAL = CONFIG.training.goal;
const UNITS: Record<string, number> = CONFIG.training.distanceUnits;
const COLON = /^(\d+):(\d{1,2})$/u;

/** Lower-cased, whitespace collapsed. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/gu, " ").trim();
}

/** The reason your words do not hold the reading, or undefined when they do: the quote is in them, and so is each number. */
function wordsWhy(reading: GoalFields, words: string): GoalNoneWhy | undefined {
	if (!normal(words).includes(normal(reading.quote))) return "quote_not_yours";
	const written = `${reading.distance ?? ""} ${reading.time ?? ""} ${reading.day ?? ""}`;
	return numbersOutside(written, numbersIn(words)).length > 0 ? "number_not_yours" : undefined;
}

/** The race your words name: the longest config race name found in them, as a whole word. */
function raceNameIn(words: string): { race: string; km: number } | undefined {
	const text = normal(words);
	const names = Object.keys(GOAL.races).sort((a, b) => b.length - a.length);
	const found = names.find((name) => new RegExp(`(?<![\\w])${name}(?![\\w])`, "u").test(text));
	return found === undefined ? undefined : { race: found, km: GOAL.races[found as keyof typeof GOAL.races] };
}

/** The race and its distance: a written distance with a unit that code knows, else the race name your words give. */
function raceOf(reading: GoalFields, words: string): { race: string; km: number } | undefined {
	const unit = UNITS[normal(reading.distanceUnit ?? "")];
	if (reading.distance !== undefined && unit !== undefined) return { race: `${reading.distance} ${reading.distanceUnit}`, km: reading.distance * unit };
	return raceNameIn(words);
}

/** A time's seconds, or the two readings of a colon time, or none when code cannot read it. */
type TimeRead = { kind: "seconds"; seconds: number } | { kind: "options"; options: [number, number] } | { kind: "bad" };

/** Whether a time's pace for the distance is in the pace range (both ends in). */
function inPaceRange(seconds: number, km: number): boolean {
	const pace = seconds / km;
	const [low = 0, high = Number.POSITIVE_INFINITY] = GOAL.paceRange;
	return pace >= low && pace <= high;
}

/** A time such as "1:45" is 1 h 45 min or 1 min 45 s: the reading in the pace range, or the two when both or neither are. */
export function timeOf(time: string, km: number): TimeRead {
	const colon = COLON.exec(time.trim());
	if (colon === null) {
		const seconds = secondsOf(time);
		return seconds === undefined ? { kind: "bad" } : { kind: "seconds", seconds };
	}
	const hours = Number(colon[1]) * 3600 + Number(colon[2]) * 60;
	const minutes = Number(colon[1]) * 60 + Number(colon[2]);
	const valid = [hours, minutes].filter((seconds) => inPaceRange(seconds, km));
	return valid.length === 1 ? { kind: "seconds", seconds: valid[0] ?? 0 } : { kind: "options", options: [hours, minutes] };
}

/** The goal the parts give: the race, and the day and the time when the reading gave them. */
function goalOf(race: { race: string; km: number }, seconds: number | undefined, day: string | undefined): Goal {
	return { race: race.race, distanceKm: race.km, ...(seconds === undefined ? {} : { seconds }), ...(day === undefined ? {} : { day }) };
}

/** The day the reading gives, as YYYY-MM-DD; undefined when it gives none, or "bad" when code cannot store it. */
function dayPart(reading: GoalFields, sentAt: string, zone: string | undefined): string | undefined | "bad" {
	if (reading.day === undefined) return undefined;
	const day = futureDayOf(reading.day, sentAt, zone);
	return "day" in day ? day.day : "bad";
}

/** The parts a goal is made of, each checked. */
interface Parts {
	race: { race: string; km: number };
	day: string | undefined;
	time: Exclude<TimeRead, { kind: "bad" }> | undefined;
}

/** The parts of the reading, or the reason one of them is not code's. */
function partsOf(reading: GoalFields, words: string, sentAt: string, zone: string | undefined): Parts | GoalNoneWhy {
	const why = wordsWhy(reading, words);
	if (why !== undefined) return why;
	const race = raceOf(reading, words);
	if (race === undefined) return "no_race";
	const day = dayPart(reading, sentAt, zone);
	if (day === "bad") return "bad_day";
	const time = reading.time === undefined ? undefined : timeOf(reading.time, race.km);
	if (time?.kind === "bad") return "bad_time";
	return { race, day, time };
}

/** The decision for the parts: a time with two readings asks which; otherwise a sure goal is stored, and an unsure one asks. */
function decide(parts: Parts, sure: boolean): GoalChecked {
	const { race, day, time } = parts;
	if (time?.kind === "options") return { do: "ask", ask: "time", goal: goalOf(race, undefined, day), options: time.options };
	const goal = goalOf(race, time?.kind === "seconds" ? time.seconds : undefined, day);
	return sure ? { do: "store", goal } : { do: "ask", ask: "sure", goal };
}

/** The check of a goal's reading against your words. `null` is no words at all: show the goal. `undefined` is no reading: none. */
export function checkGoal(reading: GoalFields | null | undefined, words: string, sentAt: string, zone: string | undefined): GoalChecked {
	if (reading === null) return { do: "show" };
	if (reading === undefined) return { do: "none", why: "no_reading" };
	const parts = partsOf(reading, words, sentAt, zone);
	if (typeof parts === "string") return { do: "none", why: parts };
	return decide(parts, reading.sure);
}
