import { describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { dayOf, dayText, instantAt } from "../../src/core/past-day.ts";

/** A Wednesday, 08:00 in UTC: the message's day is 2026-12-16 in every zone used here. */
const WED = "2026-12-16T08:00:00.000Z";

describe("dayOf: words that give the day of the message", () => {
	it("today, this morning, morning, tonight and this evening are the message's own day", () => {
		for (const words of ["today", "this morning", "morning", "tonight", "this evening", "Today."]) {
			expect(dayOf(words, WED, "UTC")).toEqual({ day: "2026-12-16" });
		}
	});

	it("yesterday, last night, yesterday morning and yesterday evening are the day before", () => {
		for (const words of ["yesterday", "last night", "yesterday morning", "yesterday evening", "On yesterday!"]) {
			expect(dayOf(words, WED, "UTC")).toEqual({ day: "2026-12-15" });
		}
	});

	it("a weekday is the most recent one on or before the message's day, in full or abbreviated", () => {
		expect(dayOf("monday", WED, "UTC")).toEqual({ day: "2026-12-14" });
		expect(dayOf("on Monday", WED, "UTC")).toEqual({ day: "2026-12-14" });
		expect(dayOf("last monday", WED, "UTC")).toEqual({ day: "2026-12-14" });
		expect(dayOf("wednesday", WED, "UTC")).toEqual({ day: "2026-12-16" });
		expect(dayOf("tue", WED, "UTC")).toEqual({ day: "2026-12-15" });
		expect(dayOf("tues", WED, "UTC")).toEqual({ day: "2026-12-15" });
		expect(dayOf("thu", WED, "UTC")).toEqual({ day: "2026-12-10" });
		expect(dayOf("thur", WED, "UTC")).toEqual({ day: "2026-12-10" });
		expect(dayOf("thurs", WED, "UTC")).toEqual({ day: "2026-12-10" });
		expect(dayOf("fri", WED, "UTC")).toEqual({ day: "2026-12-11" });
		expect(dayOf("sat", WED, "UTC")).toEqual({ day: "2026-12-12" });
		expect(dayOf("sun", WED, "UTC")).toEqual({ day: "2026-12-13" });
		expect(dayOf("mon", WED, "UTC")).toEqual({ day: "2026-12-14" });
		expect(dayOf("wed", WED, "UTC")).toEqual({ day: "2026-12-16" });
	});

	it("a weekday sent on that weekday is that day", () => {
		expect(dayOf("monday", "2026-12-14T08:00:00.000Z", "UTC")).toEqual({ day: "2026-12-14" });
		expect(dayOf("on Monday", "2026-12-14T08:00:00.000Z", "UTC")).toEqual({ day: "2026-12-14" });
	});

	it("last and a weekday, sent on that weekday, is a week ago; on another day it is the most recent one", () => {
		expect(dayOf("last Monday", "2026-12-14T08:00:00.000Z", "UTC")).toEqual({ day: "2026-12-07" });
		expect(dayOf("last Monday", "2026-12-16T08:00:00.000Z", "UTC")).toEqual({ day: "2026-12-14" });
	});

	it("a date, day first, reads in every written form", () => {
		for (const words of ["14 dec", "14 december", "dec 14", "december 14", "14th dec", "14.12", "14/12", "14 Dec."]) {
			expect(dayOf(words, WED, "UTC")).toEqual({ day: "2026-12-14" });
		}
	});

	it("a date with a year reads in every written form", () => {
		for (const words of ["14.12.2026", "14/12/2026", "14 dec 2026"]) {
			expect(dayOf(words, WED, "UTC")).toEqual({ day: "2026-12-14" });
		}
	});

	it("a date without a year is last year when this year's date would be after the message's day", () => {
		// Sent on 2 January 2027: 28 December 2027 is not yet, so it is 28 December 2026.
		expect(dayOf("28 dec", "2027-01-02T08:00:00.000Z", "UTC")).toEqual({ day: "2026-12-28" });
	});

	it("an impossible date is unreadable", () => {
		expect(dayOf("31.02", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("31 feb", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("31.02.2026", WED, "UTC")).toEqual({ why: "unreadable" });
	});

	it("tomorrow, an empty text and any other words are unreadable", () => {
		expect(dayOf("tomorrow", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("next week", WED, "UTC")).toEqual({ why: "unreadable" });
	});

	it("a day after the message's day is in the future, when it has a year", () => {
		expect(dayOf("20.12.2026", WED, "UTC")).toEqual({ why: "future" });
	});

	it("a date without a year that would be after the message's day is last year's, so it can be too old", () => {
		expect(dayOf("20.12", WED, "UTC")).toEqual({ why: "too_old" });
	});

	it("a day more than the configured number of days before the message's day is too old", () => {
		expect(CONFIG.weight.pastDays).toBe(30);
		expect(dayOf("16 nov", WED, "UTC")).toEqual({ day: "2026-11-16" });
		expect(dayOf("15 nov", WED, "UTC")).toEqual({ why: "too_old" });
	});

	it("the day is counted in the zone: late on the 16th in Tokyo is the 17th", () => {
		const late = "2026-12-16T23:30:00.000Z";
		expect(dayOf("today", late, "Asia/Tokyo")).toEqual({ day: "2026-12-17" });
		expect(dayOf("yesterday", late, "Asia/Tokyo")).toEqual({ day: "2026-12-16" });
	});
});

describe("instantAt: a local time on a day, as the instant it is", () => {
	it("is the given wall-clock time in London in winter, which is GMT", () => {
		expect(instantAt("2026-12-14", "08:00", "Europe/London")).toBe("2026-12-14T08:00:00.000Z");
	});

	it("is an hour earlier in London in summer, which is BST", () => {
		expect(instantAt("2026-07-01", "08:00", "Europe/London")).toBe("2026-07-01T07:00:00.000Z");
	});

	it("moves across London's daylight-saving change on 29 March 2026", () => {
		expect(instantAt("2026-03-28", "08:00", "Europe/London")).toBe("2026-03-28T08:00:00.000Z");
		expect(instantAt("2026-03-30", "08:00", "Europe/London")).toBe("2026-03-30T07:00:00.000Z");
	});

	it("corrects its first guess when the guess and the answer are on either side of the change", () => {
		// 06:30 on 8 March 2026 is after New York's change (07:00 UTC that day), so it is EDT, which is 10:30 UTC.
		expect(instantAt("2026-03-08", "06:30", "America/New_York")).toBe("2026-03-08T10:30:00.000Z");
	});

	it("moves across New York's daylight-saving change on 8 March 2026", () => {
		expect(instantAt("2026-03-07", "08:00", "America/New_York")).toBe("2026-03-07T13:00:00.000Z");
		expect(instantAt("2026-03-09", "08:00", "America/New_York")).toBe("2026-03-09T12:00:00.000Z");
	});

	it("gives an ISO instant in the Mac's zone when the zone is undefined", () => {
		expect(instantAt("2026-12-14", "08:00", undefined)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
	});
});

describe("dayText: how a stored day reads", () => {
	const TODAY = "2026-12-16";

	it("today and yesterday are said as such", () => {
		expect(dayText(TODAY, TODAY, "en-GB")).toBe("today");
		expect(dayText("2026-12-15", TODAY, "en-GB")).toBe("yesterday");
	});

	it("two to six days back is the weekday", () => {
		expect(dayText("2026-12-14", TODAY, "en-GB")).toBe("on Monday");
		expect(dayText("2026-12-10", TODAY, "en-GB")).toBe("on Thursday");
	});

	it("a week or more back is the date", () => {
		expect(dayText("2026-12-09", TODAY, "en-GB")).toBe("on 9 Dec");
		expect(dayText("2026-11-26", TODAY, "en-GB")).toBe("on 26 Nov");
	});

describe("dayOf: the words are matched whole, and in their written form", () => {
	it("words that only contain a day or a date are unreadable", () => {
		expect(dayOf("about 14 dec", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("14 dec later", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("about dec 14", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("dec 14 later", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("about 14.12", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("14.12 later", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("to this day", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("tothis day", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("mo on nday", WED, "UTC")).toEqual({ why: "unreadable" });
	});

	it("extra spaces and repeated punctuation do not change the day", () => {
		expect(dayOf("yesterday  morning", WED, "UTC")).toEqual({ day: "2026-12-15" });
		expect(dayOf("Today!!", WED, "UTC")).toEqual({ day: "2026-12-16" });
		expect(dayOf("yesterday !", WED, "UTC")).toEqual({ day: "2026-12-15" });
	});

	it("a date that is today's own date, written without a year, is this year's, not last year's", () => {
		expect(dayOf("16 dec", WED, "UTC")).toEqual({ day: "2026-12-16" });
	});

	it("impossible dates are unreadable, including a day of zero", () => {
		expect(dayOf("31 apr", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("29.02.2027", WED, "UTC")).toEqual({ why: "unreadable" });
		expect(dayOf("0.12", WED, "UTC")).toEqual({ why: "unreadable" });
	});
});

describe("instantAt: zones with half-hour offsets", () => {
	it("is half an hour earlier in Kolkata, which is 5:30 ahead of UTC", () => {
		expect(instantAt("2026-12-14", "08:00", "Asia/Kolkata")).toBe("2026-12-14T02:30:00.000Z");
	});
});

describe("dayText: a day after today", () => {
	it("is the date, not a weekday", () => {
		expect(dayText("2026-12-17", "2026-12-16", "en-GB")).toBe("on 17 Dec");
	});
});
});
