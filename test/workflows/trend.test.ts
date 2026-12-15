import { describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { trendFacts, trendOf } from "../../src/workflows/trend.ts";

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
