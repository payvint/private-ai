import { describe, expect, it } from "vitest";
import { fitnessTrend, type TrendRun, type TrendSettings } from "../../../../../src/workflows/training/plan/brief/fitness-trend.ts";

/** A synthetic run: 1 km at 150 m per minute, with a heart rate that gives the efficiency asked (metres per minute per beat). */
const NOW = "2026-12-16T12:00:00.000Z";
const DAY = 86_400_000;
const SPEED = 150;
const runAt = (daysAgo: number, efficiency: number): TrendRun => ({
	at: new Date(Date.parse(NOW) - daysAgo * DAY).toISOString(),
	distanceKm: 1,
	seconds: 60 / SPEED * 1000,
	hr: SPEED / efficiency,
});

/** Four runs over six weeks, with efficiency 1.0, 1.1, 1.2 and 1.3 from the oldest to the newest. The change over the window is 0.3, and its share of the mean (1.15) is 0.2608. */
const RISING = [runAt(42, 1.0), runAt(28, 1.1), runAt(14, 1.2), runAt(0, 1.3)];
const SHARE = 0.3 / 1.15;

const settings = (over: Partial<TrendSettings> = {}): TrendSettings => ({ weeks: 6, threshold: 0.02, minRuns: 4, ...over });

describe("the fitness trend: efficiency (speed over heart rate) in a least-squares line, as one word", () => {
	it("a rising efficiency is improving, a falling one declining, and a level one flat", () => {
		expect(fitnessTrend(RISING, NOW, settings())).toBe("improving");
		const falling = [runAt(42, 1.3), runAt(28, 1.2), runAt(14, 1.1), runAt(0, 1.0)];
		expect(fitnessTrend(falling, NOW, settings())).toBe("declining");
		const level = [runAt(42, 1.2), runAt(28, 1.2), runAt(14, 1.2), runAt(0, 1.2)];
		expect(fitnessTrend(level, NOW, settings())).toBe("flat");
	});

	it("the word turns on the share of the change against the threshold, both ways", () => {
		expect(fitnessTrend(RISING, NOW, settings({ threshold: SHARE - 0.01 }))).toBe("improving");
		expect(fitnessTrend(RISING, NOW, settings({ threshold: SHARE + 0.01 }))).toBe("flat");
		const falling = [runAt(42, 1.3), runAt(28, 1.2), runAt(14, 1.1), runAt(0, 1.0)];
		expect(fitnessTrend(falling, NOW, settings({ threshold: SHARE - 0.01 }))).toBe("declining");
		expect(fitnessTrend(falling, NOW, settings({ threshold: SHARE + 0.01 }))).toBe("flat");
	});

	it("the default settings come from config: the window, the threshold and the fewest runs", () => {
		expect(fitnessTrend(RISING, NOW)).toBe("improving");
	});

	it("fewer runs than the fewest give no trend", () => {
		expect(fitnessTrend(RISING.slice(1), NOW, settings())).toBeUndefined();
		expect(fitnessTrend(RISING.slice(1), NOW, settings({ minRuns: 3 }))).toBe("improving");
	});

	it("a run with no distance, no time or no heart rate is left out of the count", () => {
		const noHr = { ...RISING[0], hr: undefined } as TrendRun;
		const noDistance = { ...RISING[1], distanceKm: undefined } as TrendRun;
		const noSeconds = { ...RISING[2], seconds: undefined } as TrendRun;
		expect(fitnessTrend([noHr, noDistance, noSeconds, RISING[3] as TrendRun], NOW, settings())).toBeUndefined();
		expect(fitnessTrend([noHr, ...RISING.slice(1)], NOW, settings())).toBeUndefined();
	});

	it("runs before the window, and runs after now, are left out", () => {
		const old = runAt(43, 1.0);
		const future = runAt(-1, 2.0);
		expect(fitnessTrend([old, ...RISING.slice(1)], NOW, settings())).toBeUndefined();
		expect(fitnessTrend([...RISING, future], NOW, settings())).toBe("improving");
	});

	it("a run exactly at the window's start is in it", () => {
		expect(fitnessTrend(RISING, NOW, settings({ weeks: 6 }))).toBe("improving");
	});

	it("runs all at one moment have no line to fit, so no trend", () => {
		const same = [runAt(3, 1.0), runAt(3, 1.1), runAt(3, 1.2), runAt(3, 1.3)];
		expect(fitnessTrend(same, NOW, settings())).toBeUndefined();
	});

	it("the input is not reordered, so the same runs in any order give the same word", () => {
		const shuffled = [RISING[2], RISING[0], RISING[3], RISING[1]] as TrendRun[];
		expect(fitnessTrend(shuffled, NOW, settings())).toBe("improving");
		expect(shuffled[0]).toBe(RISING[2]);
	});
});

/** Two runs whose efficiencies are exactly 7 and 9 (speed 140 and 180 metres a minute over a heart rate of 20), so the change is exactly a quarter of the mean. Their distances and times differ, so a wrong formula shows. */
const EXACT = [
	{ at: new Date(Date.parse(NOW) - 42 * DAY).toISOString(), distanceKm: 1.4, seconds: 600, hr: 20 },
	{ at: NOW, distanceKm: 0.9, seconds: 300, hr: 20 },
];

describe("the fitness trend: the exact share decides the word, and the boundary is not counted as past it", () => {
	it("a share of about a quarter is improving at a threshold of a tenth, so the slope is the line's own", () => {
		expect(fitnessTrend(RISING, NOW, settings({ threshold: 0.1 }))).toBe("improving");
	});

	it("a share of exactly a quarter is flat at a threshold of a quarter, and improving just below it", () => {
		expect(fitnessTrend(EXACT, NOW, settings({ minRuns: 2, threshold: 0.25 }))).toBe("flat");
		expect(fitnessTrend(EXACT, NOW, settings({ minRuns: 2, threshold: 0.2499 }))).toBe("improving");
	});

	it("a falling share of exactly minus a quarter is flat at the threshold, and declining just below it", () => {
		// The older run is the more efficient one (9 against 7), so the line falls.
		const falling = [{ ...EXACT[0], distanceKm: 0.9, seconds: 300 }, { ...EXACT[1], distanceKm: 1.4, seconds: 600 }] as TrendRun[];
		expect(fitnessTrend(falling, NOW, settings({ minRuns: 2, threshold: 0.25 }))).toBe("flat");
		expect(fitnessTrend(falling, NOW, settings({ minRuns: 2, threshold: 0.2499 }))).toBe("declining");
	});
});

describe("the fitness trend: a run that lacks a value, or lies outside the window, is not counted", () => {
	const invalid: Array<[string, TrendRun]> = [
		["no heart rate", { at: NOW, distanceKm: 1, seconds: 400 }],
		["no distance", { at: NOW, seconds: 400, hr: 150 }],
		["no time", { at: NOW, distanceKm: 1, hr: 150 }],
		["a zero distance", { at: NOW, distanceKm: 0, seconds: 400, hr: 150 }],
		["a zero time", { at: NOW, distanceKm: 1, seconds: 0, hr: 150 }],
		["a zero heart rate", { at: NOW, distanceKm: 1, seconds: 400, hr: 0 }],
		["a run after now", { at: new Date(Date.parse(NOW) + DAY).toISOString(), distanceKm: 1, seconds: 400, hr: 150 }],
		["a run before the window", { at: new Date(Date.parse(NOW) - 43 * DAY).toISOString(), distanceKm: 1, seconds: 400, hr: 150 }],
	];
	for (const [label, run] of invalid) {
		it(`${label} is left out: four runs with it are still four, and five are needed to count it`, () => {
			expect(fitnessTrend([...RISING, run], NOW, settings({ minRuns: 5 }))).toBeUndefined();
			expect(fitnessTrend([...RISING, run], NOW, settings({ minRuns: 4 }))).toBe("improving");
		});
	}
});
