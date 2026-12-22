/**
 * The lines of the training brief (ticket 19), each one an item with the field it belongs to (undefined when it is private). The sums,
 * the paces, the level, the median and the trend are code's. Strength details, times, planned sessions and the target zone have no
 * field, so they stay private. This file is pure: the brief passes the window's sessions and the goal in.
 */
import { CONFIG } from "../../../../config.ts";
import { fill } from "../../../core/text.ts";
import { fitnessTrend } from "./fitness-trend.ts";
import { type Goal, kmText, weeksTo } from "../goal/format.ts";
import { median } from "../../median.ts";
import { exerciseText, groupsOf, paceText, speedText, timeText } from "../../format.ts";
import { exerciseKey } from "../../log/hints.ts";
import type { CurrentTraining, TrainingSet } from "../../../../store/trainings.ts";

/** One line of the brief: its field (undefined when it is private) and its text. */
export interface BriefItem {
	field?: string;
	text: string;
}

const B = CONFIG.training.brief;
const T = B.texts;
const STRENGTH = "strength";

/** A session with its week, by the week index (0 is this week). */
export interface PlacedSession {
	training: CurrentTraining;
	week: number;
}

/** The sessions, oldest first (then by their order stored). */
export function byTime(sessions: readonly CurrentTraining[]): CurrentTraining[] {
	return [...sessions].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id - b.id);
}

/** The distance of each sport in the week, summed, in the order the sports first appear. */
function sportDistances(week: number, sessions: readonly CurrentTraining[]): BriefItem[] {
	const totals = new Map<string, number>();
	for (const session of sessions) {
		if (session.sport === STRENGTH || session.distanceKm === undefined) continue;
		totals.set(session.sport, (totals.get(session.sport) ?? 0) + session.distanceKm);
	}
	return [...totals].map(([sport, km]) => ({ field: "distances", text: fill(T.weekDistance, { week, sport, km: kmText(km) }) }));
}

/** The longest run of the week, when it has one with a distance. */
function longRun(week: number, sessions: readonly CurrentTraining[]): BriefItem[] {
	const runs = sessions.filter((session) => session.sport === "run" && session.distanceKm !== undefined);
	const longest = runs.reduce<CurrentTraining | undefined>((best, run) => (best === undefined || (run.distanceKm ?? 0) > (best.distanceKm ?? 0) ? run : best), undefined);
	return longest === undefined ? [] : [{ field: "distances", text: fill(T.weekLong, { week, km: kmText(longest.distanceKm ?? 0) }) }];
}

/** The fastest run of the week by pace (the key session), with its pace. */
function keyRun(week: number, sessions: readonly CurrentTraining[]): BriefItem[] {
	const timed = sessions.filter((session) => session.sport === "run" && session.distanceKm !== undefined && session.seconds !== undefined);
	const pace = (run: CurrentTraining): number => (run.seconds ?? 0) / (run.distanceKm ?? 1);
	const fastest = timed.reduce<CurrentTraining | undefined>((best, run) => (best === undefined || pace(run) < pace(best) ? run : best), undefined);
	if (fastest === undefined) return [];
	return [{ field: "paces", text: fill(T.weekKey, { week, pace: paceText(fastest.seconds ?? 0, fastest.distanceKm ?? 1) }) }];
}

/** The strength of the week, by exercise: the total reps, or the total seconds held when it had no reps. Private: it has no field. */
function strengthTotals(week: number, sessions: readonly CurrentTraining[]): BriefItem[] {
	const totals = new Map<string, { name: string; reps: number; seconds: number; hasReps: boolean }>();
	for (const set of sessions.flatMap((session) => session.sets)) {
		const key = exerciseKey(set.exercise);
		const total = totals.get(key) ?? { name: set.exercise, reps: 0, seconds: 0, hasReps: false };
		totals.set(key, addSet(total, set));
	}
	return [...totals.values()].map((total) => {
		const unit = total.hasReps ? T.repsUnit : T.holdUnit;
		const amount = total.hasReps ? total.reps : total.seconds;
		return { text: fill(T.weekStrength, { week, name: total.name, total: amount, unit }) };
	});
}

/** One set added to a running total of an exercise. */
function addSet(total: { name: string; reps: number; seconds: number; hasReps: boolean }, set: TrainingSet): typeof total {
	return {
		name: total.name,
		reps: total.reps + (set.reps ?? 0),
		seconds: total.seconds + (set.seconds ?? 0),
		hasReps: total.hasReps || set.reps !== undefined,
	};
}

/** The week's lines by week: each sport's distance, the long run, the key run and the strength. */
export function weekItems(week: number, sessions: readonly CurrentTraining[]): BriefItem[] {
	return [...sportDistances(week, sessions), ...longRun(week, sessions), ...keyRun(week, sessions), ...strengthTotals(week, sessions)];
}

/** The exercises of a strength session, as its sets are grouped. */
function exercisesText(sets: readonly TrainingSet[]): string {
	return groupsOf([...sets]).map(([name, group]) => exerciseText(name, group)).join(", ");
}

/** A pace for the sport: per 100 m for a swim, speed for a ride, per km for a run, walk or hike. Undefined for the others. */
function paceItem(session: CurrentTraining, week: number, n: number): BriefItem | undefined {
	const { sport, seconds, distanceKm } = session;
	if (seconds === undefined || distanceKm === undefined) return undefined;
	if (CONFIG.training.pacePer100m.includes(sport)) return { field: "paces", text: fill(T.sessionPace100, { week, n, pace: paceText(seconds, distanceKm * 10) }) };
	if (CONFIG.training.speed.includes(sport)) return { field: "paces", text: fill(T.sessionSpeed, { week, n, speed: speedText(seconds, distanceKm) }) };
	if (CONFIG.training.pacePerKm.includes(sport)) return { field: "paces", text: fill(T.sessionPace, { week, n, pace: paceText(seconds, distanceKm) }) };
	return undefined;
}

/** One session, session by session: its distance (distances), its time (private), its pace (paces); a strength session's exercises (private). */
function sessionItems(week: number, n: number, session: CurrentTraining): BriefItem[] {
	if (session.sport === STRENGTH) return [{ text: fill(T.sessionSets, { week, n, exercises: exercisesText(session.sets) }) }];
	const items: BriefItem[] = [];
	if (session.distanceKm !== undefined) items.push({ field: "distances", text: fill(T.sessionDistance, { week, n, sport: session.sport, km: kmText(session.distanceKm) }) });
	if (session.seconds !== undefined) items.push({ text: fill(T.sessionTime, { week, n, time: timeText(session.seconds) }) });
	const pace = paceItem(session, week, n);
	return pace === undefined ? items : [...items, pace];
}

/** The lines of one week, session by session, each numbered by its order in the week. */
export function sessionLines(week: number, sessions: readonly CurrentTraining[]): BriefItem[] {
	return byTime(sessions).flatMap((session, index) => sessionItems(week, index + 1, session));
}

/** The lines of the goal: its time (goal), its race (raceType) and the weeks to go (weeksToGo), with no date. */
export function goalItems(goal: Goal | undefined, now: string, zone: string | undefined): BriefItem[] {
	if (goal === undefined) return [{ text: T.noGoal }];
	const items: BriefItem[] = [];
	if (goal.seconds !== undefined) items.push({ field: "goal", text: fill(T.goalTime, { time: timeText(goal.seconds) }) });
	items.push({ field: "raceType", text: fill(T.race, { race: goal.race, km: kmText(goal.distanceKm) }) });
	if (goal.day !== undefined) items.push({ field: "weeksToGo", text: fill(T.weeksToGo, { weeks: Math.max(0, weeksTo(goal.day, now, zone)) }) });
	return items;
}

/** Your level, from the weekly running distance over the window: the highest word whose km you reach. Undefined with too few runs. */
export function levelItems(sessions: readonly PlacedSession[]): BriefItem[] {
	const runs = sessions.filter((placed) => placed.training.sport === "run" && placed.training.distanceKm !== undefined);
	if (runs.length < B.levelMinRuns) return [];
	const weekly = runs.reduce((sum, placed) => sum + (placed.training.distanceKm ?? 0), 0) / B.weeks;
	const reached = [...B.levels].sort((a, b) => a.km - b.km).filter((level) => weekly >= level.km);
	const word = reached[reached.length - 1]?.word ?? "";
	return [{ field: "level", text: fill(T.level, { level: word }) }];
}

/** The sessions per week: the median of the weeks that had any training. */
export function sessionsPerWeekItems(sessions: readonly PlacedSession[]): BriefItem[] {
	const counts = new Map<number, number>();
	for (const placed of sessions) counts.set(placed.week, (counts.get(placed.week) ?? 0) + 1);
	const usual = median([...counts.values()]);
	return usual === undefined ? [] : [{ field: "sessionsPerWeek", text: fill(T.perWeek, { count: usual }) }];
}

/** The fitness trend: one word from the runs, or a line saying there are not enough runs with heart rate. */
export function trendItems(sessions: readonly CurrentTraining[], now: string): BriefItem[] {
	const word = fitnessTrend(
		sessions.filter((session) => session.sport === "run"),
		now,
	);
	return [{ field: "trend", text: word === undefined ? T.noTrend : fill(T.trend, { word }) }];
}
