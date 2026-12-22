/**
 * The goal in your profile (ticket 18): its text, the weeks to go, and the duration a goal time offers. A race with a number in its
 * name ("10 km") is its own name; any other race shows its distance. This file is pure: the zone comes in as an argument.
 */
import { CONFIG } from "../../../../config.ts";
import { localDay } from "../../../../core/day.ts";
import { fill } from "../../../core/text.ts";
import { timeText } from "../../format.ts";

const TEXTS = CONFIG.training.texts;
const DAY_MS = 86_400_000;

/** A goal: the race as you name it, its distance in km, the time in seconds and the day (YYYY-MM-DD), when you gave them. */
export interface Goal {
	race: string;
	distanceKm: number;
	seconds?: number;
	day?: string;
}

/** A distance in km, to one decimal: "21.1". */
export function kmText(km: number): string {
	return km.toFixed(1);
}

/** A day as the goal names it, such as "12 April 2027". */
function longDayText(day: string): string {
	return new Intl.DateTimeFormat(CONFIG.time.locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

/** The goal without the words around it: "half marathon (21.1 km) in 1:45:00 on 12 April 2027". */
export function goalBody(goal: Goal): string {
	const race = /\d/.test(goal.race) ? goal.race : fill(TEXTS.goalBody, { race: goal.race, km: kmText(goal.distanceKm) });
	const time = goal.seconds === undefined ? "" : fill(TEXTS.goalTimePart, { time: timeText(goal.seconds) });
	const day = goal.day === undefined ? "" : fill(TEXTS.goalDayPart, { day: longDayText(goal.day) });
	return `${race}${time}${day}`;
}

/** Whole weeks from the message's day to the day of a goal (a day in the past is negative). */
export function weeksTo(day: string, sentAt: string, zone: string | undefined): number {
	const from = Date.parse(`${localDay(sentAt, zone)}T00:00:00Z`);
	return Math.floor((Date.parse(`${day}T00:00:00Z`) - from) / DAY_MS / 7);
}

/** A count of weeks as text: "1 week", "16 weeks". */
export function weeksText(weeks: number): string {
	return weeks === 1 ? TEXTS.goalWeekText : fill(TEXTS.goalWeeksText, { count: weeks });
}

/** The weeks part of a goal's line: ", 16 weeks from now", or ", less than a week from now" under one week. */
function weeksPart(day: string, sentAt: string, zone: string | undefined): string {
	const weeks = weeksTo(day, sentAt, zone);
	if (weeks < 1) return TEXTS.goalSoonPart;
	return fill(TEXTS.goalWeeksPart, { weeks: weeksText(weeks) });
}

/** The goal as the reply says it: "Your goal: half marathon (21.1 km) in 1:45:00 on 12 April 2027, 16 weeks from now.". */
export function goalLine(goal: Goal, sentAt: string, zone: string | undefined): string {
	const weeks = goal.day === undefined ? "" : weeksPart(goal.day, sentAt, zone);
	return fill(TEXTS.goalStoredLine, { body: goalBody(goal), weeks });
}

/** A duration as a goal time's button says it: "1 h 45 min" from an hour, else "1 min 45 s". */
export function durationText(seconds: number): string {
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	if (hours > 0) return `${hours} h ${minutes} min`;
	return `${minutes} min ${seconds % 60} s`;
}
