import { describe, expect, it } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import { trendFacts, trendOf, weightLines } from "../../../src/workflows/weight/trend.ts";

const SINCE = "2026-12-08T08:00:00.000Z";

describe("the weight trend, computed in code", () => {
	it("with no weight in the window, the trend has no average, and the facts say so", () => {
		expect(trendOf([], SINCE)).toEqual({ count: 0 });
		expect(trendOf([{ at: "2026-12-01T08:00:00.000Z", kg: 80 }], SINCE)).toEqual({ count: 0 });
		expect(trendFacts({ count: 0 }, 7)).toEqual([CONFIG.weight.noneLine.replace("{days}", "7")]);
	});

	it("with one weight, the average is that weight, and there is no change", () => {
		const trend = trendOf([{ at: "2026-12-14T08:00:00.000Z", kg: 70.24 }], SINCE);
		expect(trend).toEqual({ count: 1, average: 70.2 });
		expect(trendFacts(trend, 7)).toEqual(["Average over the last 7 days: 70.2 kg, from 1 weights."]);
	});

	it("the average is over the weights in the window, and the change runs from the first to the last", () => {
		const points = [
			{ at: "2026-12-10T08:00:00.000Z", kg: 70.0 },
			{ at: "2026-12-12T08:00:00.000Z", kg: 70.4 },
			{ at: "2026-12-14T08:00:00.000Z", kg: 69.7 },
			{ at: "2026-12-01T08:00:00.000Z", kg: 95 },
		];
		const trend = trendOf(points, SINCE);
		expect(trend).toEqual({ count: 3, average: 70, change: -0.3 });
		expect(trendFacts(trend, 7)).toEqual([
			"Average over the last 7 days: 70.0 kg, from 3 weights.",
			"Change over that time: -0.3 kg.",
		]);
	});

	it("a rise is shown with a plus sign, and a point on the window's first instant is inside it", () => {
		const trend = trendOf([{ at: SINCE, kg: 69 }, { at: "2026-12-14T08:00:00.000Z", kg: 70.3 }], SINCE);
		expect(trend.change).toBe(1.3);
		expect(trendFacts(trend, 7)[1]).toBe("Change over that time: +1.3 kg.");
	});
});

describe("the list of stored weights, written in code", () => {
	const DAY_TWO = { at: "2026-12-16T07:00:00.000Z", kg: 79.8 };
	const DAY_TWO_LATER = { at: "2026-12-16T19:00:00.000Z", kg: 80.0 };
	const DAY_ONE = { at: "2026-12-14T08:00:00.000Z", kg: 80.1 };

	it("two weights on one day and one on another: a header, then one line per day, oldest day first, values in time order", () => {
		const lines = weightLines([DAY_TWO, DAY_TWO_LATER, DAY_ONE], 7, "UTC");
		expect(lines).toEqual([CONFIG.weight.listHeader.replace("{days}", "7"), "Mon 14 Dec: 80.1 kg", "Wed 16 Dec: 79.8, 80.0 kg"]);
	});

	it("with no points, there is no list at all", () => {
		expect(weightLines([], 7, "UTC")).toEqual([]);
	});

	it("a weight at 23:30 UTC is on the next local day in Berlin, and on the same day in UTC", () => {
		const late = { at: "2026-12-15T23:30:00.000Z", kg: 80.5 };
		expect(weightLines([late], 7, "Europe/Berlin")[1]).toBe("Wed 16 Dec: 80.5 kg");
		expect(weightLines([late], 7, "UTC")[1]).toBe("Tue 15 Dec: 80.5 kg");
	});

	it("the comma Intl puts after the weekday is gone from the day", () => {
		for (const line of weightLines([DAY_ONE, DAY_TWO], 7, "UTC").slice(1)) {
			expect(line).toMatch(/^\w{3} \d{1,2} \w{3}: /);
		}
	});
});
