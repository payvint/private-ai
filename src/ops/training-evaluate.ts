/**
 * The evaluate op of the training reader (ticket 18): for each training logged by the act step, code's facts about it, against the
 * similar sessions before it and, for a run with a goal, against the goal. The reply writes each evaluation from its facts. Every log
 * written is evaluated, also when the same message asked a question. The facts are code's; no model runs here.
 */
import { CONFIG } from "../config.ts";
import type { Op } from "../core/ops.ts";
import { goalFacts } from "../intake/goal-progress.ts";
import type { Goal } from "../intake/goal-format.ts";
import { cardioFacts, similarCardioOf, type StrengthSession, strengthFacts, strengthSessionsOf } from "../intake/training-compare.ts";
import { groupsOf } from "../intake/training-format.ts";
import { currentGoal } from "../store/goal.ts";
import { type CurrentTraining, type ExerciseSet, exerciseHistory, type StoredTraining, trainingsOf, trainingsSince, type Training } from "../store/trainings.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import { op } from "./food-reader.ts";
import type { Written } from "./training-act.ts";

/** One logged training's evaluation: the words it was logged from (with how it felt), and the facts code computed for it. */
export interface Evaluated {
	brief: string;
	facts: string[];
}

const DAY_MS = 86_400_000;
const SETTINGS = CONFIG.training.evaluation;

/** The brief the reply is written from: the training's words, with how it felt when you said so. */
export function briefOf(training: Training): string {
	return training.felt === undefined ? training.words : `${training.words} (${training.felt})`;
}

/** The logged trainings of a write list, with their stored ids: each write that stored a row takes the task's next row. */
export function loggedOf(written: readonly Written[], rows: readonly StoredTraining[]): Array<{ id: number; training: Training }> {
	let next = 0;
	const logged: Array<{ id: number; training: Training }> = [];
	for (const item of written) {
		if (item.kind === "removed") continue;
		const row = rows[next];
		next += 1;
		if (item.kind === "log" && row !== undefined) logged.push({ id: row.id, training: item.training });
	}
	return logged;
}

/** An exercise's history as its sessions: one per task and time, with the reps and hold seconds added up and the top load. */
export function sessionsOf(history: readonly ExerciseSet[]): StrengthSession[] {
	const sessions = new Map<string, StrengthSession>();
	for (const item of history) {
		const key = `${item.task}\u0000${item.at}`;
		const session = sessions.get(key) ?? { task: item.task, at: item.at, reps: 0 };
		session.reps += item.set.reps ?? 0;
		if (item.set.seconds !== undefined) session.seconds = (session.seconds ?? 0) + item.set.seconds;
		if (item.set.kg !== undefined) session.kg = Math.max(session.kg ?? 0, item.set.kg);
		sessions.set(key, session);
	}
	return [...sessions.values()];
}

/** The longest run, in km, of the trainings of the goal's sport within the recent window before this one. */
function longestOf(trainings: readonly CurrentTraining[], current: CurrentTraining): number | undefined {
	const since = Date.parse(current.at) - CONFIG.training.goal.recentDays * DAY_MS;
	const distances = trainings.flatMap((item) =>
		item.sport === CONFIG.training.goal.sport && item.distanceKm !== undefined && Date.parse(item.at) >= since && Date.parse(item.at) <= Date.parse(current.at) ? [item.distanceKm] : [],
	);
	return distances.length === 0 ? undefined : Math.max(...distances);
}

/** The strength facts of each exercise of the training, against the earlier sessions that had it. */
function strengthFactsOf(deps: WorkflowDeps, current: CurrentTraining): string[] {
	return groupsOf(current.sets).flatMap(([name, sets]) => {
		const sessions = strengthSessionsOf({ task: current.task, at: current.at }, sessionsOf(exerciseHistory(deps.db, name)));
		return strengthFacts(name, sets, sessions);
	});
}

/** The facts of one logged training: the comparison with similar sessions, and the goal's progress for a run with a goal. */
function factsOf(deps: WorkflowDeps, current: CurrentTraining, trainings: readonly CurrentTraining[], goal: Goal | undefined, sentAt: string): string[] {
	if (current.sport === "strength") return strengthFactsOf(deps, current);
	const facts = cardioFacts(current, similarCardioOf(current, trainings));
	if (goal === undefined || current.sport !== CONFIG.training.goal.sport) return facts;
	const run = current.seconds !== undefined && current.distanceKm !== undefined ? { distanceKm: current.distanceKm, seconds: current.seconds } : undefined;
	return [...facts, ...goalFacts(goal, { sentAt, zone: deps.zone, run, longestKm: longestOf(trainings, current) })];
}

/** How far back the trainings are read: the window of an earlier session, from as far back as a training can be logged. */
function sinceOf(sentAt: string): string {
	return new Date(Date.parse(sentAt) - (SETTINGS.days + CONFIG.weight.pastDays + 1) * DAY_MS).toISOString();
}

/** The evaluate op: each logged training's facts, from the trainings stored and the goal. */
export function evaluateOp(deps: WorkflowDeps): Op {
	return op({
		name: "training.evaluate",
		label: "comparing your training",
		inputs: { written: "private", sentAt: "private" },
		outputs: { evaluated: "private" },
		run: async (context, inputs) => {
			const sentAt = String(inputs.sentAt);
			const logged = loggedOf(inputs.written as Written[], trainingsOf(deps.db, String(context.task)));
			const trainings = trainingsSince(deps.db, sinceOf(sentAt));
			const goal = currentGoal(deps.db);
			const evaluated: Evaluated[] = [];
			for (const item of logged) {
				const current = trainings.find((other) => other.id === item.id);
				if (current !== undefined) evaluated.push({ brief: briefOf(item.training), facts: factsOf(deps, current, trainings, goal, sentAt) });
			}
			return { evaluated };
		},
	});
}
