/**
 * Weeks by number (ticket 19): a session is placed by the week of its local day, counted from the week of now. Week 0 is this week and
 * week -1 the one before. The days are calendar days (YYYY-MM-DD read as UTC dates), so no zone or daylight-saving change moves one.
 * A week starts on the day config names (training.brief.weekStart, 0 for Sunday). This file is pure.
 */
import { CONFIG } from "../../../../config.ts";
import { localDay } from "../../../../core/day.ts";

const DAY_MS = 86_400_000;

/** A calendar day as a count of days since 1970, so two days subtract to a number of days. */
export function dayNumberOf(day: string): number {
	return Date.parse(`${day}T00:00:00Z`) / DAY_MS;
}

/** The first day of the week a calendar day is in, as a count of days. */
function weekStartOf(dayNumber: number): number {
	const weekday = new Date(dayNumber * DAY_MS).getUTCDay();
	return dayNumber - ((weekday - CONFIG.training.brief.weekStart + 7) % 7);
}

/** The week of a moment, counted in its local day from the week of now: 0 this week, -1 the one before, and so on. */
export function weekIndexOf(at: string, now: string, zone: string | undefined): number {
	const weekOfAt = weekStartOf(dayNumberOf(localDay(at, zone)));
	const weekOfNow = weekStartOf(dayNumberOf(localDay(now, zone)));
	return (weekOfAt - weekOfNow) / 7;
}
