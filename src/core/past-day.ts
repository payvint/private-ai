/**
 * The day your words name (ticket 53): "yesterday", "on Monday", "14 Dec", "14.12". Code reads the words, never the model. A day
 * is counted in your zone (see day.ts), and all the calendar arithmetic is on YYYY-MM-DD in UTC, so daylight saving cannot move
 * a day. Dates are day first (config time.locale is en-GB). This file is pure: the zone and the clock come in as arguments.
 */
import { CONFIG } from "../config.ts";
import { localDay } from "./day.ts";

/** Why words name no day we can store: they are unreadable, the day is after the message's day, or it is older than the limit. */
export type DayWhy = "unreadable" | "future" | "too_old";

/** The day of the words as YYYY-MM-DD, or why it is not one we can store. */
export type DayResult = { day: string } | { why: DayWhy };

const DAY_MS = 86_400_000;

const WEEKDAYS: Record<string, number> = {
	sunday: 0,
	sun: 0,
	monday: 1,
	mon: 1,
	tuesday: 2,
	tue: 2,
	tues: 2,
	wednesday: 3,
	wed: 3,
	thursday: 4,
	thu: 4,
	thur: 4,
	thurs: 4,
	friday: 5,
	fri: 5,
	saturday: 6,
	sat: 6,
};

const MONTHS: Record<string, number> = {
	jan: 1,
	january: 1,
	feb: 2,
	february: 2,
	mar: 3,
	march: 3,
	apr: 4,
	april: 4,
	may: 5,
	jun: 6,
	june: 6,
	jul: 7,
	july: 7,
	aug: 8,
	august: 8,
	sep: 9,
	sept: 9,
	september: 9,
	oct: 10,
	october: 10,
	nov: 11,
	november: 11,
	dec: 12,
	december: 12,
};

/** Words that name the message's own day, and words that name the day before it. */
const SAME_DAY = new Set(["today", "this morning", "morning", "tonight", "this evening"]);
const DAY_BEFORE = new Set(["yesterday", "last night", "yesterday morning", "yesterday evening"]);

/** "14 dec", "14th december", "14 dec 2026": day, month name, and an optional year. */
const DAY_MONTH = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:\s+(\d{4}))?$/;
/** "dec 14", "december 14th": month name, then day. */
const MONTH_DAY = /^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?$/;
/** "14.12", "14/12/2026": day, month, and an optional year. */
const NUMERIC = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?$/;

interface DateWords {
	day: number;
	month: number;
	year: number | undefined;
}

/** Lower-cased, trimmed, with trailing punctuation and extra spaces dropped. */
function normal(words: string): string {
	return words.toLowerCase().trim().replace(/[.!?,;:]+$/, "").trim().replace(/\s+/g, " ");
}

/** The words without a leading "on ", "last " or "this ". */
function bareOf(text: string): string {
	return text.replace(/^(on|last|this) /, "");
}

/** The day of a YYYY-MM-DD as a UTC date, for calendar arithmetic. */
function utcOf(day: string): number {
	const [year, month, date] = day.split("-").map(Number);
	return Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1);
}

/** The YYYY-MM-DD of a UTC date number. */
function dayOfUtc(time: number): string {
	return new Date(time).toISOString().slice(0, 10);
}

/** How many days `day` is before `base` (negative when it is after). */
function daysBetween(day: string, base: string): number {
	return Math.round((utcOf(base) - utcOf(day)) / DAY_MS);
}

/** The day that words name relative to the message's day: 0 for today, 1 for yesterday, a weekday's days back. Undefined otherwise. */
function relativeBack(text: string, base: string): number | undefined {
	const bare = bareOf(text);
	for (const candidate of [text, bare]) {
		if (SAME_DAY.has(candidate)) return 0;
		if (DAY_BEFORE.has(candidate)) return 1;
	}
	const weekday = WEEKDAYS[bare];
	if (weekday === undefined) return undefined;
	const baseWeekday = new Date(utcOf(base)).getUTCDay();
	const back = (baseWeekday - weekday + 7) % 7;
	// "last Monday" said on a Monday is a week ago; a plain "Monday" or "on Monday" is that day.
	return back === 0 && text.startsWith("last ") ? 7 : back;
}

/** A date from its day, its month (a number, or a month's name) and its year (if any). Undefined when a part is not one we read. */
function dateOf(day: string | undefined, month: string | undefined, year: string | undefined): DateWords | undefined {
	const monthNumber = /^\d+$/.test(month ?? "") ? Number(month) : MONTHS[month ?? ""];
	if (day === undefined || monthNumber === undefined) return undefined;
	return { day: Number(day), month: monthNumber, year: year === undefined ? undefined : Number(year) };
}

/** The day, month and year (if any) that a date reads as, or undefined when the words are not a date. */
function dateWordsOf(bare: string): DateWords | undefined {
	const numeric = NUMERIC.exec(bare);
	if (numeric !== null) return dateOf(numeric[1], numeric[2], numeric[3]);
	const dayFirst = DAY_MONTH.exec(bare);
	if (dayFirst !== null) return dateOf(dayFirst[1], dayFirst[2], dayFirst[3]);
	const monthFirst = MONTH_DAY.exec(bare);
	return monthFirst === null ? undefined : dateOf(monthFirst[2], monthFirst[1], undefined);
}

/** The YYYY-MM-DD of a year, month and day, or undefined when the date does not exist (31 February). */
function isoDayOf(year: number, month: number, day: number): string | undefined {
	const time = Date.UTC(year, month - 1, day);
	const date = new Date(time);
	if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
	return dayOfUtc(time);
}

/** A date's YYYY-MM-DD: with its year, or else this year's, or last year's when this year's would be after the message's day. */
function dateDay(words: DateWords, base: string): string | undefined {
	if (words.year !== undefined) return isoDayOf(words.year, words.month, words.day);
	const baseYear = Number(base.slice(0, 4));
	const thisYear = isoDayOf(baseYear, words.month, words.day);
	if (thisYear === undefined) return undefined;
	return thisYear > base ? isoDayOf(baseYear - 1, words.month, words.day) : thisYear;
}

/** The YYYY-MM-DD the words name, or undefined when they name no day code can read. */
function resolve(words: string, base: string): string | undefined {
	const text = normal(words);
	const back = relativeBack(text, base);
	if (back !== undefined) return dayOfUtc(utcOf(base) - back * DAY_MS);
	const dateWords = dateWordsOf(bareOf(text));
	return dateWords === undefined ? undefined : dateDay(dateWords, base);
}

/** The day words with the punctuation and spaces at their two ends taken off, so "yesterday," is "yesterday" (ticket 17, eval part 3). The inside is kept, so "14.12" stays. */
export function dayWordsOf(words: string): string {
	return words.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "");
}

/**
 * The day the words name, counted from the message's day in the zone. Words that name no day, a day after the message's day, or
 * a day more than `CONFIG.weight.pastDays` before it, are refused with the reason.
 */
export function dayOf(words: string, sentAt: string, zone: string | undefined): DayResult {
	const base = localDay(sentAt, zone);
	const day = resolve(words, base);
	if (day === undefined) return { why: "unreadable" };
	const back = daysBetween(day, base);
	if (back < 0) return { why: "future" };
	if (back > CONFIG.weight.pastDays) return { why: "too_old" };
	return { day };
}

/** The offset of a zone at an instant, in milliseconds: local wall-clock time minus the instant. */
function offsetAt(instant: number, zone: string | undefined): number {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: zone,
		hourCycle: "h23",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	}).formatToParts(new Date(instant));
	const value = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
	const wall = Date.UTC(value("year"), value("month") - 1, value("day"), value("hour"), value("minute"), value("second"));
	return wall - Math.floor(instant / 1000) * 1000;
}

/**
 * The ISO instant of a local wall-clock time on a day, in the zone (undefined = the Mac's). The zone's offset is found at a first
 * guess, then corrected at that instant, so a daylight-saving change between the guess and the answer is still right.
 */
export function instantAt(day: string, time: string, zone: string | undefined): string {
	const wall = Date.parse(`${day}T${time}:00.000Z`);
	const first = wall - offsetAt(wall, zone);
	const second = wall - offsetAt(first, zone);
	return new Date(second).toISOString();
}

/** How a stored day reads, relative to today: "today", "yesterday", "on Monday" for two to six days back, else "on 14 Dec". */
export function dayText(day: string, today: string, locale: string): string {
	const back = daysBetween(day, today);
	if (back === 0) return "today";
	if (back === 1) return "yesterday";
	const date = new Date(utcOf(day));
	if (back >= 2 && back <= 6) return `on ${new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(date)}`;
	return `on ${new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(date)}`;
}

/** Why words name no future day code can store (ticket 18): they are unreadable, the day is today or past, or it is too far ahead. */
export type FutureWhy = "unreadable" | "past" | "too_far";

/** The day of the words as YYYY-MM-DD ahead of the message's day, or why it is not one we can store. */
export type FutureDayResult = { day: string } | { why: FutureWhy };

/**
 * The day a goal's words name (ticket 18). A date with no year is this year's, or next year's when this year's is before the message's
 * day; a weekday is the next one (a week on when it is that weekday today). Today and the days before it are past, and a day more than
 * `CONFIG.training.goal.maxDays` ahead is too far.
 */
export function futureDayOf(words: string, sentAt: string, zone: string | undefined): FutureDayResult {
	const base = localDay(sentAt, zone);
	const day = futureResolve(words, base);
	if (day === undefined) return { why: "unreadable" };
	if (day <= base) return { why: "past" };
	if (daysBetween(base, day) > CONFIG.training.goal.maxDays) return { why: "too_far" };
	return { day };
}

/** The YYYY-MM-DD a future day's words name, or undefined. Words of today or the days before it resolve too, for the caller to refuse. */
function futureResolve(words: string, base: string): string | undefined {
	const text = normal(words);
	const bare = bareOf(text);
	const weekday = WEEKDAYS[bare];
	if (weekday !== undefined) {
		const ahead = (weekday - new Date(utcOf(base)).getUTCDay() + 7) % 7 || 7;
		return dayOfUtc(utcOf(base) + ahead * DAY_MS);
	}
	const back = relativeBack(text, base);
	if (back !== undefined) return dayOfUtc(utcOf(base) - back * DAY_MS);
	const dateWords = dateWordsOf(bare);
	if (dateWords === undefined) return undefined;
	if (dateWords.year !== undefined) return isoDayOf(dateWords.year, dateWords.month, dateWords.day);
	const baseYear = Number(base.slice(0, 4));
	const thisYear = isoDayOf(baseYear, dateWords.month, dateWords.day);
	if (thisYear === undefined) return undefined;
	return thisYear < base ? isoDayOf(baseYear + 1, dateWords.month, dateWords.day) : thisYear;
}
