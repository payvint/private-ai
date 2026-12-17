import { describe, expect, it } from "vitest";
import { configuredZone, dayWord, localDay } from "../../src/core/day.ts";

const BERLIN = "Europe/Berlin";
const NEW_YORK = "America/New_York";

describe("your local day", () => {
	it("the day of a moment is taken in the zone given, where the UTC date can differ", () => {
		// 23:50 UTC on the 15th is 00:50 on the 16th in Berlin, and 18:50 on the 15th in New York.
		expect(localDay("2026-12-15T23:50:00.000Z", BERLIN)).toBe("2026-12-16");
		expect(localDay("2026-12-15T23:50:00.000Z", NEW_YORK)).toBe("2026-12-15");
	});

	it("with no zone, the Mac's zone is used, and the day is written YYYY-MM-DD", () => {
		expect(localDay("2026-12-15T12:00:00.000Z", undefined)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});

	it("the zone is empty by default, which means the Mac's zone", () => {
		expect(configuredZone()).toBeUndefined();
	});

	it("a moment on the same local day as now reads as today", () => {
		const now = new Date("2026-12-16T06:00:00.000Z");
		expect(dayWord("2026-12-16T05:00:00.000Z", now, BERLIN)).toBe("today");
	});

	it("a moment on the local day before now reads as yesterday, even across a month and a year", () => {
		// 23:50 Berlin on the 15th is 22:50 UTC; handled at 00:10 Berlin on the 16th.
		expect(dayWord("2026-12-15T22:50:00.000Z", new Date("2026-12-15T23:10:00.000Z"), BERLIN)).toBe("yesterday");
		// 21:00 Berlin on the 31st, handled on New Year's Day in Berlin.
		expect(dayWord("2026-12-31T20:00:00.000Z", new Date("2027-01-01T08:00:00.000Z"), BERLIN)).toBe("yesterday");
	});

	it("an older moment reads as its date", () => {
		expect(dayWord("2026-12-14T12:00:00.000Z", new Date("2026-12-16T12:00:00.000Z"), BERLIN)).toBe("2026-12-14");
	});
});
