/**
 * The fitness trend (ticket 19): the efficiency of your runs, their speed in metres a minute over their heart rate, in a least-squares
 * line through the runs of the window. The change over the window, as a share of the mean efficiency, is one word: above the threshold
 * is improving, below minus it declining, else flat. Fewer runs with a distance, a time and a heart rate than the fewest give no trend.
 * This file is pure: the settings default to config, and the caller passes the runs and now.
 */
import { CONFIG } from "../../../../config.ts";

/** A run as the trend reads it: when it was done, and its distance, time and heart rate when it has them. */
export interface TrendRun {
	at: string;
	distanceKm?: number;
	seconds?: number;
	hr?: number;
}

/** The window in weeks, the share of change that counts, and the fewest runs a trend needs. */
export interface TrendSettings {
	weeks: number;
	threshold: number;
	minRuns: number;
}

export type Trend = "improving" | "flat" | "declining";

const DAY_MS = 86_400_000;

/** The settings in config. */
function configured(): TrendSettings {
	const brief = CONFIG.training.brief;
	return { weeks: brief.trendWeeks, threshold: brief.trendThreshold, minRuns: brief.trendMinRuns };
}

/** A run as a point: its day relative to now (negative for the past), and its efficiency. Undefined when it lacks a value or is outside the window. */
function pointOf(run: TrendRun, now: number, start: number): { x: number; y: number } | undefined {
	const { distanceKm, seconds, hr } = run;
	if (distanceKm === undefined || seconds === undefined || hr === undefined) return undefined;
	if (distanceKm <= 0 || seconds <= 0 || hr <= 0) return undefined;
	const at = Date.parse(run.at);
	if (at < start || at > now) return undefined;
	const metresPerMinute = (distanceKm * 1000) / (seconds / 60);
	return { x: (at - now) / DAY_MS, y: metresPerMinute / hr };
}

/** The slope of the least-squares line through the points, or undefined when the points share one day (no line to fit). */
function slopeOf(points: readonly { x: number; y: number }[]): number | undefined {
	const count = points.length;
	const meanX = points.reduce((sum, point) => sum + point.x, 0) / count;
	const meanY = points.reduce((sum, point) => sum + point.y, 0) / count;
	const sxx = points.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
	const sxy = points.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0);
	return sxx === 0 ? undefined : sxy / sxx;
}

/** The trend of the runs up to now, as one word; undefined when there are too few runs with the values, or no line to fit. */
export function fitnessTrend(runs: readonly TrendRun[], now: string, settings: TrendSettings = configured()): Trend | undefined {
	const nowMs = Date.parse(now);
	const start = nowMs - settings.weeks * 7 * DAY_MS;
	const points = runs.flatMap((run) => {
		const point = pointOf(run, nowMs, start);
		return point === undefined ? [] : [point];
	});
	if (points.length < settings.minRuns) return undefined;
	const slope = slopeOf(points);
	if (slope === undefined) return undefined;
	const meanY = points.reduce((sum, point) => sum + point.y, 0) / points.length;
	const share = (slope * settings.weeks * 7) / meanY;
	if (share > settings.threshold) return "improving";
	if (share < -settings.threshold) return "declining";
	return "flat";
}
