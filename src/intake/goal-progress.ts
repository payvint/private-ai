/**
 * The progress of a run against your goal (ticket 18), as the facts the reply may use: the weeks to go, the goal's pace, this run's
 * pace against it, and the longest run of the last weeks as a share of the race. Every number is code's. This file is pure.
 */
import { CONFIG } from "../config.ts";
import { fill } from "../workflows/text.ts";
import { kmText, type Goal, weeksText, weeksTo } from "./goal-format.ts";
import { paceText, timeText } from "./training-format.ts";

const TEXTS = CONFIG.training.texts;

/** What the goal is compared with: the sent time and zone, this run (when it is one), and the longest run in the recent window. */
export interface GoalProgressInput {
	sentAt: string;
	zone: string | undefined;
	run?: { distanceKm: number; seconds: number };
	longestKm?: number;
}

/** The goal's facts: the weeks to go (when it has a day), the goal pace (when it has a time), this run against it, and the longest run's share. */
export function goalFacts(goal: Goal, input: GoalProgressInput): string[] {
	const facts: string[] = [];
	if (goal.day !== undefined) {
		const weeks = weeksTo(goal.day, input.sentAt, input.zone);
		facts.push(fill(TEXTS.goalToGoLine, { race: goal.race, weeks: weeksText(weeks) }));
	}
	if (goal.seconds !== undefined) {
		facts.push(...paceFacts(goal, goal.seconds, input.run));
	}
	if (input.longestKm !== undefined) {
		const share = Math.round((input.longestKm / goal.distanceKm) * 100);
		facts.push(
			fill(TEXTS.goalLongLine, { days: CONFIG.training.goal.recentDays, km: kmText(input.longestKm), share, race: goal.race, raceKm: kmText(goal.distanceKm) }),
		);
	}
	return facts;
}

/** The goal pace line, and this run's line when the run has a pace: seconds per km compared on their rounded values. */
function paceFacts(goal: Goal, seconds: number, run: GoalProgressInput["run"]): string[] {
	const goalSeconds = seconds;
	const goalLine = fill(TEXTS.goalPaceLine, { goal: paceText(goalSeconds, goal.distanceKm), time: timeText(goalSeconds), km: kmText(goal.distanceKm) });
	if (run === undefined) return [goalLine];
	const goalRounded = Math.round(goalSeconds / goal.distanceKm);
	const runRounded = Math.round(run.seconds / run.distanceKm);
	const diff = Math.abs(runRounded - goalRounded);
	const runLine =
		diff === 0
			? fill(TEXTS.runGoalSameLine, { pace: paceText(run.seconds, run.distanceKm) })
			: fill(TEXTS.runGoalLine, { pace: paceText(run.seconds, run.distanceKm), diff, way: runRounded > goalRounded ? TEXTS.slower : TEXTS.faster });
	return [goalLine, runLine];
}
