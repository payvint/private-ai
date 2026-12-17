/**
 * The weight trend (architecture, section 11): the average over the last few days, and the change across them. Code computes
 * both; the local model only phrases the reply, and the reply's numbers are checked against the facts code gives.
 */
import { CONFIG } from "../config.ts";
import type { Bound } from "./bound.ts";
import type { Message } from "./deps.ts";
import { fill, formatKg, signed } from "./text.ts";

export interface TrendInput extends Message {
	/** The words that asked, such as "how's my weight going?". */
	text: string;
	bound?: Bound;
	/** When you sent the words, as an ISO string. The window counts back from it. */
	sentAt?: string;
}

export interface Point {
	at: string;
	kg: number;
}

export interface Trend {
	count: number;
	average?: number;
	change?: number;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

/**
 * The trend of the points measured at or after `since`: how many, their average, and the change from the first to the last
 * (only with two or more). Times are ISO strings, which sort as their dates do.
 */
export function trendOf(points: readonly Point[], since: string): Trend {
	const inside = points.filter((point) => point.at >= since).sort((a, b) => a.at.localeCompare(b.at));
	const first = inside[0];
	const last = inside.at(-1);
	if (first === undefined || last === undefined) return { count: 0 };
	const average = round1(inside.reduce((sum, point) => sum + point.kg, 0) / inside.length);
	return inside.length < 2 ? { count: inside.length, average } : { count: inside.length, average, change: round1(last.kg - first.kg) };
}

/** The facts a trend reply may use, one line each, in the words config.json gives. */
export function trendFacts(trend: Trend, days: number): string[] {
	if (trend.average === undefined) return [fill(CONFIG.weight.noneLine, { days })];
	const lines = [fill(CONFIG.weight.averageLine, { days, average: formatKg(trend.average), count: trend.count })];
	if (trend.change !== undefined) lines.push(fill(CONFIG.weight.changeLine, { change: signed(trend.change) }));
	return lines;
}
