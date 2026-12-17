/**
 * Your day (ticket 39). A moment is placed in a local day with Intl, so the zone's own rules (daylight saving, for one) decide the
 * date. The zone comes from config.json: "" means the Mac's zone, which is undefined here.
 */
import { CONFIG } from "../config.ts";

/** The zone config.json names, or undefined for the Mac's zone (the setting is "" by default). */
export function configuredZone(): string | undefined {
	return CONFIG.time.zone === "" ? undefined : CONFIG.time.zone;
}

/** The YYYY-MM-DD of a moment in a zone (undefined = the Mac's zone). */
export function localDay(iso: string, zone: string | undefined): string {
	const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(iso));
	const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? "";
	return `${value("year")}-${value("month")}-${value("day")}`;
}

/** The day before a YYYY-MM-DD day. Calendar arithmetic in UTC, so no zone or daylight-saving change can shift it. */
function previousDay(day: string): string {
	const [year, month, date] = day.split("-").map(Number);
	return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) - 1)).toISOString().slice(0, 10);
}

/** How a message's day reads against now: "today", "yesterday", or else the date as YYYY-MM-DD. */
export function dayWord(sentAt: string, now: Date, zone: string | undefined): string {
	const today = localDay(now.toISOString(), zone);
	const day = localDay(sentAt, zone);
	if (day === today) return "today";
	if (day === previousDay(today)) return "yesterday";
	return day;
}
