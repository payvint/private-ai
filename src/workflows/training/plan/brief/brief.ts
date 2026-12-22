/**
 * The training brief (ticket 19): your goal, your level, your sessions per week, the fitness trend, and your last weeks, as labelled
 * lines. Each line says which field it belongs to. The public part holds only the lines of the fields you approved; everything else is
 * private and stays on the Mac. With no approval answered, nothing is public. This file is pure: the window's trainings come in.
 */
import { CONFIG } from "../../../../config.ts";
import { type BriefItem, byTime, goalItems, levelItems, type PlacedSession, sessionLines, sessionsPerWeekItems, trendItems, weekItems } from "./items.ts";
import { weekIndexOf } from "./week.ts";
import type { Goal } from "../goal/format.ts";
import type { CurrentTraining } from "../../../../store/trainings.ts";

export type { BriefItem } from "./items.ts";

/** What the brief is built from: now and the zone (for the weeks), the goal, and your current trainings (any window; this reads the weeks it needs). */
export interface BriefInput {
	now: string;
	zone: string | undefined;
	goal: Goal | undefined;
	trainings: readonly CurrentTraining[];
}

/** The public and the private lines of a brief: the public ones are the lines of the approved fields, the rest are private. */
export interface BriefParts {
	public: string[];
	private: string[];
}

/** Your trainings placed in the weeks the brief sums up: the last `weeks` weeks, this one included. Future trainings are left out. */
function windowOf(input: BriefInput): PlacedSession[] {
	const first = -(CONFIG.training.brief.weeks - 1);
	return input.trainings
		.map((training) => ({ training, week: weekIndexOf(training.at, input.now, input.zone) }))
		.filter((placed) => placed.week >= first && placed.week <= 0);
}

/** The lines of each week that had sessions, oldest week first. */
function weekLines(sessions: readonly PlacedSession[]): BriefItem[] {
	const first = -(CONFIG.training.brief.weeks - 1);
	const lines: BriefItem[] = [];
	for (let week = first; week <= 0; week++) {
		const inWeek = sessions.filter((placed) => placed.week === week).map((placed) => placed.training);
		if (inWeek.length > 0) lines.push(...weekItems(week, inWeek));
	}
	return lines;
}

/** The session-by-session lines of the last two weeks: week -1, then week 0. */
function lastWeeksLines(sessions: readonly PlacedSession[]): BriefItem[] {
	return [-1, 0].flatMap((week) => sessionLines(week, sessions.filter((placed) => placed.week === week).map((placed) => placed.training)));
}

/** The lines the brief has, in order, each with its field (or none, for a private line). Planned sessions and the target zone are private placeholders. */
export function buildBrief(input: BriefInput): BriefItem[] {
	const sessions = windowOf(input);
	const sorted = byTime(input.trainings);
	return [
		...goalItems(input.goal, input.now, input.zone),
		...levelItems(sessions),
		...sessionsPerWeekItems(sessions),
		...trendItems(sorted, input.now),
		...weekLines(sessions),
		...lastWeeksLines(sessions),
		{ text: CONFIG.training.brief.texts.planned },
		{ text: CONFIG.training.brief.texts.zone },
	];
}

/**
 * Splits the lines into the public part and the private part. A line is public only when its field is approved. With no approval
 * answered (undefined), every line is private.
 */
export function splitBrief(items: readonly BriefItem[], allowed: readonly string[] | undefined): BriefParts {
	const shown = (item: BriefItem): boolean => item.field !== undefined && allowed?.includes(item.field) === true;
	return {
		public: items.filter(shown).map((item) => item.text),
		private: items.filter((item) => !shown(item)).map((item) => item.text),
	};
}
