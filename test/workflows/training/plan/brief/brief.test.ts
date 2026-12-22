import { describe, expect, it } from "vitest";
import type { Goal } from "../../../../../src/workflows/training/plan/goal/format.ts";
import { buildBrief, type BriefItem, splitBrief } from "../../../../../src/workflows/training/plan/brief/brief.ts";
import { weekIndexOf } from "../../../../../src/workflows/training/plan/brief/week.ts";
import type { CurrentTraining } from "../../../../../src/store/trainings.ts";

const NOW = "2026-12-16T12:00:00.000Z";
const DAY = 86_400_000;
const ago = (days: number): string => new Date(Date.parse(NOW) - days * DAY - 3 * 3_600_000).toISOString();

let nextId = 1;
/** A synthetic training, done `days` before now. Its words and felt note carry canary text the public brief must never show. */
function session(over: Partial<CurrentTraining> & { days: number }): CurrentTraining {
	const { days, ...rest } = over;
	return {
		id: nextId++,
		task: `task-${nextId}`,
		at: ago(days),
		sport: "run",
		words: "CANARY-WORDS Hyde Park",
		felt: "CANARY-FELT",
		sets: [],
		distanceKm: 5,
		seconds: 1800,
		hr: 151,
		...rest,
	};
}

/** Every item of the brief with its field, and the texts of one field's items. */
const textsOf = (items: BriefItem[], field: string): string[] => items.filter((item) => item.field === field).map((item) => item.text);

describe("the training brief: weeks by number, the last two weeks session by session, and the fields of each item", () => {
	it("week 0 is this week and week -1 the one before, counted from the local day of now", () => {
		expect(weekIndexOf(NOW, NOW, undefined)).toBe(0);
		expect(weekIndexOf(ago(1), NOW, undefined)).toBe(0);
		expect(weekIndexOf(ago(9), NOW, undefined)).toBe(-1);
		expect(weekIndexOf(ago(20), NOW, undefined)).toBe(-3);
	});

	it("a week starts on the configured day: a Sunday is the last day of its Monday week", () => {
		// 2026-12-13 is a Sunday, 2026-12-14 a Monday, and NOW (2026-12-16) a Wednesday.
		expect(weekIndexOf("2026-12-13T10:00:00.000Z", NOW, undefined)).toBe(-1);
		expect(weekIndexOf("2026-12-14T10:00:00.000Z", NOW, undefined)).toBe(0);
	});

	it("a session late on a day is counted in the zone's day, across a daylight-saving change", () => {
		// 2026-03-29 23:30 UTC is 00:30 on Monday 30 March in London (British summer time), so it is in week 0 once now is Wednesday 1 April.
		const now = "2026-04-01T10:00:00.000Z";
		expect(weekIndexOf("2026-03-29T23:30:00.000Z", now, "Europe/London")).toBe(0);
		expect(weekIndexOf("2026-03-29T23:30:00.000Z", now, "UTC")).toBe(-1);
	});

	it("the weekly distances add up per sport, and the long run is the longest one of the week", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [session({ days: 0, distanceKm: 5 }), session({ days: 1, distanceKm: 5.5 }), session({ days: 2, distanceKm: 12 })],
		});
		const distances = textsOf(items, "distances").join("\n");
		expect(distances).toContain("week 0, run: 22.5 km");
		expect(distances).toContain("week 0, longest run: 12.0 km");
	});

	it("the fastest run of the week, by pace, is the key session and shows its pace", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [session({ days: 1, distanceKm: 5, seconds: 1800 }), session({ days: 2, distanceKm: 10, seconds: 3000 })],
		});
		// 1800 s over 5 km is 6:00 /km; 3000 s over 10 km is 5:00 /km, the faster one.
		expect(textsOf(items, "paces").join("\n")).toContain("fastest run: pace 5:00 /km");
	});

	it("the last two weeks are listed session by session, numbered in their week by their order", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [session({ days: 1, distanceKm: 5, seconds: 1800 }), session({ days: 0, distanceKm: 8, seconds: 2400 }), session({ days: 9, distanceKm: 4, seconds: 1200 })],
		});
		const distances = textsOf(items, "distances").join("\n");
		expect(distances).toContain("week 0, session 1: run 5.0 km");
		expect(distances).toContain("week 0, session 2: run 8.0 km");
		expect(distances).toContain("week -1, session 1: run 4.0 km");
		expect(textsOf(items, "paces").join("\n")).toContain("week 0, session 2: pace 5:00 /km");
	});

	it("the sessions per week is the median of the weeks that had any training", () => {
		const trainings = [
			session({ days: 0 }),
			session({ days: 1 }),
			session({ days: 2 }),
			session({ days: 9 }),
			session({ days: 25 }),
			session({ days: 26 }),
		];
		// Week 0 has 3, week -1 has 1, week -4 has 2, and the other weeks have none.
		expect(textsOf(buildBrief({ now: NOW, zone: undefined, goal: undefined, trainings }), "sessionsPerWeek")).toEqual(["sessions per week: 2"]);
	});

	it("the level is the word for the weekly running distance over the window, and the threshold is inclusive", () => {
		// 8 runs of 20 km, one in each of the 8 weeks: 160 km over 8 weeks is 20 km a week, which is intermediate.
		const eightWeeks = Array.from({ length: 8 }, (_, week) => session({ days: week * 7 + 1, distanceKm: 20 }));
		expect(textsOf(buildBrief({ now: NOW, zone: undefined, goal: undefined, trainings: eightWeeks }), "level")).toEqual(["level: intermediate"]);
		const few = [session({ days: 1, distanceKm: 40 }), session({ days: 2, distanceKm: 40 })];
		expect(textsOf(buildBrief({ now: NOW, zone: undefined, goal: undefined, trainings: few }), "level")).toEqual([]);
	});

	it("the goal: its time, its race and the weeks to go, each an item of its own field, with no date", () => {
		const goal: Goal = { race: "half marathon", distanceKm: 21.0975, seconds: 6300, day: "2027-04-12" };
		const items = buildBrief({ now: NOW, zone: undefined, goal, trainings: [] });
		expect(textsOf(items, "goal")).toEqual(["goal time 1:45:00"]);
		expect(textsOf(items, "raceType")).toEqual(["race: half marathon, 21.1 km"]);
		expect(textsOf(items, "weeksToGo")).toEqual(["weeks to go: 16"]);
	});

	it("the strength sessions are private: their exercises, reps and holds, with no field", () => {
		const strength = session({ days: 1, sport: "strength", distanceKm: undefined, seconds: undefined, hr: undefined, sets: [{ exercise: "pull ups", reps: 10 }, { exercise: "pull ups", reps: 8 }] });
		const items = buildBrief({ now: NOW, zone: undefined, goal: undefined, trainings: [strength] });
		const privateText = items.filter((item) => item.field === undefined).map((item) => item.text).join("\n");
		expect(privateText).toContain("pull ups");
		expect(privateText).toContain("18 reps");
		expect(items.some((item) => item.field !== undefined && item.text.includes("pull ups"))).toBe(false);
	});

	it("the planned sessions and the time in the target zone are a private place, saying so", () => {
		const items = buildBrief({ now: NOW, zone: undefined, goal: undefined, trainings: [] });
		const privateText = items.filter((item) => item.field === undefined).map((item) => item.text).join("\n");
		expect(privateText).toContain("planned sessions: none yet");
		expect(privateText).toContain("not available until Garmin activities");
	});

	it("the fitness trend is one word, or says there are not enough runs", () => {
		expect(textsOf(buildBrief({ now: NOW, zone: undefined, goal: undefined, trainings: [] }), "trend")).toEqual([
			"fitness trend: not enough runs with heart rate yet",
		]);
	});

});

describe("the split of the brief: only an approved field is public, and nothing else ever is", () => {
	const trainings = [
		session({ days: 1, distanceKm: 5, seconds: 1800, hr: 177 }),
		session({ days: 2, distanceKm: 12, seconds: 4200, hr: 166 }),
		session({ days: 3, distanceKm: 9, seconds: 3000, hr: 158 }),
		session({ days: 4, distanceKm: 6, seconds: 2100, hr: 160 }),
	];
	const goal: Goal = { race: "10k", distanceKm: 10, seconds: 3000, day: "2027-02-27" };
	const items = buildBrief({ now: NOW, zone: undefined, goal, trainings });

	it("with no setting answered, nothing is public: every item is private", () => {
		const parts = splitBrief(items, undefined);
		expect(parts.public).toEqual([]);
		expect(parts.private.length).toBe(items.length);
	});

	it("with no field approved, nothing is public either", () => {
		expect(splitBrief(items, []).public).toEqual([]);
	});

	it("an item is public only when its own field is approved", () => {
		const parts = splitBrief(items, ["distances"]);
		expect(parts.public.length).toBeGreaterThan(0);
		for (const text of parts.public) expect(textsOf(items, "distances")).toContain(text);
	});

	for (const field of ["goal", "raceType", "weeksToGo", "sessionsPerWeek", "level", "distances", "paces", "trend"]) {
		it(`turning ${field} off leaves its items out of the public part, and nothing else changes`, () => {
			const allowed = ["goal", "raceType", "weeksToGo", "sessionsPerWeek", "level", "distances", "paces", "trend"].filter((name) => name !== field);
			const parts = splitBrief(items, allowed);
			for (const text of textsOf(items, field)) expect(parts.public).not.toContain(text);
			const everyOther = items.filter((item) => item.field !== undefined && item.field !== field).map((item) => item.text);
			for (const text of everyOther) expect(parts.public).toContain(text);
		});
	}

	it("no approved combination ever makes public a date, a heart rate, a felt note, a word you wrote or a place", () => {
		const all = ["goal", "raceType", "weeksToGo", "sessionsPerWeek", "level", "distances", "paces", "trend"];
		const publicText = splitBrief(items, all).public.join("\n");
		expect(publicText).not.toMatch(/\d{4}-\d{2}-\d{2}/u);
		expect(publicText).not.toMatch(/January|February|March|April|May|June|July|August|September|October|November|December/u);
		expect(publicText).not.toMatch(/Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/u);
		for (const hr of ["177", "166", "158", "160"]) expect(publicText).not.toContain(`HR ${hr}`);
		expect(publicText).not.toContain("CANARY");
		expect(publicText).not.toContain("Hyde Park");
		expect(publicText).not.toMatch(/heart rate \d/u);
	});

	it("the dates of the goal are never in the public part: the day shows only as weeks to go", () => {
		const publicText = splitBrief(items, ["goal", "raceType", "weeksToGo"]).public.join("\n");
		expect(publicText).toContain("weeks to go");
		expect(publicText).not.toContain("2027");
		expect(publicText).not.toContain("February");
	});
});

describe("the brief's edges: the window, the order of sessions, and which session counts for what", () => {
	const linesOf = (items: BriefItem[]): string[] => items.map((item) => item.text);

	it("the window is the last eight weeks: a session seven weeks back is in it, one eight weeks back is not, and a future week is not", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [session({ days: 50, distanceKm: 5 }), session({ days: 57, distanceKm: 6 }), session({ days: -8, distanceKm: 7 })],
		});
		const text = linesOf(items).join("\n");
		expect(text).toContain("week -7, run: 5.0 km");
		expect(text).not.toContain("week -8");
		expect(text).not.toContain("week 1");
		expect(text).not.toContain("6.0 km");
		expect(text).not.toContain("7.0 km");
	});

	it("each week's lines hold only that week's sessions", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [session({ days: 0, distanceKm: 5 }), session({ days: 9, distanceKm: 7 })],
		});
		const distances = textsOf(items, "distances");
		expect(distances).toContain("week 0, run: 5.0 km");
		expect(distances).toContain("week -1, run: 7.0 km");
		expect(distances).not.toContain("week 0, run: 12.0 km");
	});

	it("sessions are numbered in the order they were done, whatever order they came in", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [session({ days: 0, distanceKm: 8 }), session({ days: 2, distanceKm: 12 }), session({ days: 1, distanceKm: 5 })],
		});
		const distances = textsOf(items, "distances");
		expect(distances).toContain("week 0, session 1: run 12.0 km");
		expect(distances).toContain("week 0, session 2: run 5.0 km");
		expect(distances).toContain("week 0, session 3: run 8.0 km");
	});

	it("the long run is the longest run of the week: a ride, however far, is not one", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [session({ days: 1, sport: "ride", distanceKm: 40, seconds: 3600 }), session({ days: 2, distanceKm: 12 }), session({ days: 0, distanceKm: 8 })],
		});
		expect(textsOf(items, "distances")).toContain("week 0, longest run: 12.0 km");
	});

	it("the key session is the fastest run by pace: a run with no time, and a ride, are never it", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [session({ days: 1, distanceKm: 5, seconds: 1800 }), session({ days: 2, distanceKm: 10, seconds: 3000 }), session({ days: 0, distanceKm: 8, seconds: undefined }), session({ days: 0, sport: "ride", distanceKm: 40, seconds: 3600 })],
		});
		expect(textsOf(items, "paces").join("\n")).toContain("week 0, fastest run: pace 5:00 /km");
	});

	it("the strength of a week: an exercise is one row whatever its spelling, reps add up, and holds are seconds", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [
				session({ days: 1, sport: "strength", distanceKm: undefined, seconds: undefined, hr: undefined, sets: [{ exercise: "pull ups", reps: 10 }, { exercise: "pull ups", reps: 8 }] }),
				session({ days: 0, sport: "strength", distanceKm: undefined, seconds: undefined, hr: undefined, sets: [{ exercise: "Pull-ups", reps: 5 }] }),
				session({ days: 0, sport: "strength", distanceKm: undefined, seconds: undefined, hr: undefined, sets: [{ exercise: "plank", seconds: 30 }, { exercise: "plank", seconds: 40 }] }),
			],
		});
		const privateText = items.filter((item) => item.field === undefined).map((item) => item.text).join("\n");
		expect(privateText).toContain("week 0, pull ups: 23 reps");
		expect(privateText).toContain("week 0, plank: 70 s held");
	});

	it("a strength session's distance is not a distance, and its exercises are private, numbered, with their sets", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [session({ days: 0, sport: "strength", distanceKm: 3, seconds: undefined, hr: undefined, sets: [{ exercise: "pull ups", reps: 10 }, { exercise: "pull ups", reps: 8 }] })],
		});
		expect(textsOf(items, "distances").join("\n")).not.toContain("strength");
		const privateText = items.filter((item) => item.field === undefined).map((item) => item.text).join("\n");
		expect(privateText).toContain("week 0, session 1: pull ups 10, 8");
	});

	it("each sport is paced its own way: a swim per 100 m, a ride by speed, a run per km, and a session's time is private", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [
				session({ days: 2, sport: "swim", distanceKm: 1, seconds: 1500, hr: undefined }),
				session({ days: 1, sport: "ride", distanceKm: 40, seconds: 3600, hr: undefined }),
				session({ days: 0, distanceKm: 5, seconds: 1800, hr: undefined }),
			],
		});
		const paces = textsOf(items, "paces").join("\n");
		expect(paces).toContain("week 0, session 1: pace 2:30 /100 m");
		expect(paces).toContain("week 0, session 2: speed 40.0 km/h");
		expect(paces).toContain("week 0, session 3: pace 6:00 /km");
		const privateText = items.filter((item) => item.field === undefined).map((item) => item.text).join("\n");
		expect(privateText).toContain("week 0, session 3: in 30:00");
		expect(textsOf(items, "distances").join("\n")).not.toContain("in 30:00");
	});

	it("with no sessions and no goal, the brief holds only the no-goal, trend, planned and zone lines, in that order", () => {
		expect(linesOf(buildBrief({ now: NOW, zone: undefined, goal: undefined, trainings: [] }))).toEqual([
			"no goal set yet",
			"fitness trend: not enough runs with heart rate yet",
			"planned sessions: none yet (ticket 20)",
			"time in the target zone: not available until Garmin activities (ticket 37)",
		]);
	});

	it("with every field approved, no public line is left in the private part", () => {
		const trainings = [session({ days: 1, distanceKm: 5, seconds: 1800, hr: 170 }), session({ days: 2, distanceKm: 12, seconds: 4200, hr: 160 })];
		const items = buildBrief({ now: NOW, zone: undefined, goal: { race: "10k", distanceKm: 10, seconds: 3000, day: "2027-02-27" }, trainings });
		const parts = splitBrief(items, ["goal", "raceType", "weeksToGo", "sessionsPerWeek", "level", "distances", "paces", "trend"]);
		expect(parts.public.length + parts.private.length).toBe(items.length);
		for (const text of parts.public) expect(parts.private).not.toContain(text);
	});
});

describe("the brief's lines, exactly: a week with one run, rides that are not runs, and the parts that may be missing", () => {
	const lines = (trainings: CurrentTraining[], goal?: Goal): string[] => buildBrief({ now: NOW, zone: undefined, goal, trainings }).map((item) => item.text);

	it("one run in this week gives exactly its lines, in order", () => {
		expect(lines([session({ days: 0, distanceKm: 5, seconds: 1500, hr: undefined })])).toEqual([
			"no goal set yet",
			"sessions per week: 1",
			"fitness trend: not enough runs with heart rate yet",
			"week 0, run: 5.0 km",
			"week 0, longest run: 5.0 km",
			"week 0, fastest run: pace 5:00 /km",
			"week 0, session 1: run 5.0 km",
			"week 0, session 1: in 25:00",
			"week 0, session 1: pace 5:00 /km",
			"planned sessions: none yet (ticket 20)",
			"time in the target zone: not available until Garmin activities (ticket 37)",
		]);
	});

	it("rides are not runs: three rides make no level, and four rides with heart rate make no trend", () => {
		const rides = [0, 1, 2, 3].map((index) => session({ days: index * 14 + 1, sport: "ride", distanceKm: 30, seconds: 3600, hr: 170 - index * 6 }));
		const items = buildBrief({ now: NOW, zone: undefined, goal: undefined, trainings: rides });
		expect(textsOf(items, "level")).toEqual([]);
		expect(textsOf(items, "trend")).toEqual(["fitness trend: not enough runs with heart rate yet"]);
	});

	it("a goal with no time and no day gives only its race: no goal time and no weeks to go", () => {
		const items = buildBrief({ now: NOW, zone: undefined, goal: { race: "half marathon", distanceKm: 21.0975 }, trainings: [] });
		expect(textsOf(items, "goal")).toEqual([]);
		expect(textsOf(items, "weeksToGo")).toEqual([]);
		expect(textsOf(items, "raceType")).toEqual(["race: half marathon, 21.1 km"]);
	});

	it("a run with no time is not paced, and a run with no distance has no distance line", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [session({ days: 0, distanceKm: 5, seconds: undefined, hr: undefined }), session({ days: 1, distanceKm: undefined, seconds: 1200, hr: undefined })],
		});
		const all = items.map((item) => item.text).join("\n");
		expect(all).not.toContain("NaN");
		expect(textsOf(items, "paces").join("\n")).not.toContain("pace");
		expect(textsOf(items, "distances").join("\n")).toContain("week 0, run: 5.0 km");
	});

	it("sessions done at the same moment are numbered in the order they were stored", () => {
		const first = session({ days: 0, distanceKm: 5 });
		const second = session({ days: 0, distanceKm: 7 });
		const items = buildBrief({ now: NOW, zone: undefined, goal: undefined, trainings: [second, first] });
		expect(textsOf(items, "distances")).toContain("week 0, session 1: run 5.0 km");
	});

	it("exercises of one session are joined with commas, in the order they were done", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [session({ days: 0, sport: "strength", distanceKm: undefined, seconds: undefined, hr: undefined, sets: [{ exercise: "push ups", reps: 15 }, { exercise: "pull ups", reps: 10 }] })],
		});
		expect(items.filter((item) => item.field === undefined).map((item) => item.text)).toContain("week 0, session 1: push ups 15, pull ups 10");
	});

	it("the sessions per week count only the window: a week eight weeks back is not in the median", () => {
		const items = buildBrief({
			now: NOW,
			zone: undefined,
			goal: undefined,
			trainings: [session({ days: 0 }), session({ days: 57 }), session({ days: 57 })],
		});
		expect(textsOf(items, "sessionsPerWeek")).toEqual(["sessions per week: 1"]);
	});
});
