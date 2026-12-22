/**
 * The comparison of a logged training with the similar ones before it (ticket 18), as the facts the reply may use. A cardio session is
 * similar when it is the same sport and, when it has a distance, within the distance band; a strength exercise is compared with the
 * earlier sessions that had it. Each number is code's: a median of the similar ones, and the difference from this session. This file is
 * pure: the caller reads the trainings and the exercise's history.
 */
import { CONFIG } from "../../../config.ts";
import { median } from "../median.ts";
import { fill } from "../../core/text.ts";
import { paceText, speedText } from "../format.ts";
import type { CurrentTraining, TrainingSet } from "../../../store/trainings.ts";

const TEXTS = CONFIG.training.texts;
const SETTINGS = CONFIG.training.evaluation;
const DAY_MS = 86_400_000;

/** One earlier session of a strength exercise: its task, when it was done, its total reps, its top load and its total hold seconds. */
export interface StrengthSession {
	task: string;
	at: string;
	reps: number;
	kg?: number;
	seconds?: number;
}

/** The time of an ISO string, in milliseconds. */
function timeOf(iso: string): number {
	return Date.parse(iso);
}

/** Rounds to one decimal, as the reply shows it, so a difference adds up to what is shown. */
function oneDecimal(value: number): number {
	return Math.round(value * 10) / 10;
}

/** A value as text, with at most one decimal and no trailing zero: "60", "57.5". */
function numberText(value: number): string {
	return String(oneDecimal(value));
}

/** The earlier sessions of the same sport, within the days limit, with a distance in the band when this one has a distance. */
function isSimilar(current: CurrentTraining, other: CurrentTraining, since: number): boolean {
	if (other.id === current.id || other.sport !== current.sport) return false;
	if (timeOf(other.at) >= timeOf(current.at) || timeOf(other.at) < since) return false;
	if (current.distanceKm === undefined) return true;
	return other.distanceKm !== undefined && Math.abs(other.distanceKm - current.distanceKm) <= SETTINGS.distanceBand * current.distanceKm;
}

/** The last few similar cardio sessions before this one, newest first. */
export function similarCardioOf(current: CurrentTraining, trainings: readonly CurrentTraining[]): CurrentTraining[] {
	const since = timeOf(current.at) - SETTINGS.days * DAY_MS;
	return trainings
		.filter((other) => isSimilar(current, other, since))
		.sort((a, b) => timeOf(b.at) - timeOf(a.at) || b.id - a.id)
		.slice(0, SETTINGS.similar);
}

/** The one-of-your-first fact, for a count of sessions below the minimum: "one of your first runs". */
function firstFact(noun: string): string[] {
	return [fill(TEXTS.firstLine, { noun })];
}

/** The distance line: this session's distance against the usual one, to one decimal. */
function distanceFact(current: CurrentTraining, similar: readonly CurrentTraining[], noun: string): string[] {
	const usual = median(similar.flatMap((item) => (item.distanceKm === undefined ? [] : [item.distanceKm])));
	if (current.distanceKm === undefined || usual === undefined) return [];
	const km = oneDecimal(current.distanceKm);
	const usualKm = oneDecimal(usual);
	const diff = oneDecimal(km - usualKm);
	const count = similar.length;
	if (diff === 0) return [fill(TEXTS.distanceSameLine, { km: km.toFixed(1), usual: usualKm.toFixed(1), count, noun })];
	const way = diff > 0 ? TEXTS.more : TEXTS.less;
	return [fill(TEXTS.distanceLine, { km: km.toFixed(1), diff: Math.abs(diff).toFixed(1), way, usual: usualKm.toFixed(1), count, noun })];
}

/** The pace line for a swim: seconds per 100 m, from its distance, against the similar swims' pace per 100 m. */
function pace100Fact(current: CurrentTraining, similar: readonly CurrentTraining[], noun: string): string[] {
	if (!CONFIG.training.pacePer100m.includes(current.sport) || current.seconds === undefined || current.distanceKm === undefined) return [];
	const paces = similar.flatMap((item) => (item.seconds === undefined || item.distanceKm === undefined ? [] : [item.seconds / (item.distanceKm * 10)]));
	const usual = median(paces);
	if (usual === undefined) return [];
	const pace = Math.round(current.seconds / (current.distanceKm * 10));
	const usualPace = Math.round(usual);
	const diff = pace - usualPace;
	const shown = paceText(current.seconds, current.distanceKm * 10);
	const usualShown = paceText(usual, 1);
	const count = similar.length;
	if (diff === 0) return [fill(TEXTS.pace100SameLine, { pace: shown, usual: usualShown, count, noun })];
	const way = diff < 0 ? TEXTS.faster : TEXTS.slower;
	return [fill(TEXTS.pace100Line, { pace: shown, diff: Math.abs(diff), way, usual: usualShown, count, noun })];
}

/** The speed line for a ride: km/h to one decimal, against the similar rides' speed. */
function speedFact(current: CurrentTraining, similar: readonly CurrentTraining[], noun: string): string[] {
	if (!CONFIG.training.speed.includes(current.sport) || current.seconds === undefined || current.distanceKm === undefined) return [];
	const speeds = similar.flatMap((item) => (item.seconds === undefined || item.distanceKm === undefined ? [] : [oneDecimal((item.distanceKm / item.seconds) * 3600)]));
	const usual = median(speeds);
	if (usual === undefined) return [];
	const speed = oneDecimal((current.distanceKm / current.seconds) * 3600);
	const usualSpeed = oneDecimal(usual);
	const diff = oneDecimal(speed - usualSpeed);
	const shown = speedText(current.seconds, current.distanceKm);
	const count = similar.length;
	if (diff === 0) return [fill(TEXTS.speedSameLine, { speed: shown, usual: usualSpeed.toFixed(1), count, noun })];
	const way = diff > 0 ? TEXTS.more : TEXTS.less;
	return [fill(TEXTS.speedLine, { speed: shown, diff: Math.abs(diff).toFixed(1), way, usual: usualSpeed.toFixed(1), count, noun })];
}

/** The pace line for a sport with a pace per km: seconds per km, compared on their rounded values, as the reply shows them. */
function paceFact(current: CurrentTraining, similar: readonly CurrentTraining[], noun: string): string[] {
	if (!CONFIG.training.pacePerKm.includes(current.sport) || current.seconds === undefined || current.distanceKm === undefined) return [];
	const paces = similar.flatMap((item) => (item.seconds === undefined || item.distanceKm === undefined ? [] : [item.seconds / item.distanceKm]));
	const usual = median(paces);
	if (usual === undefined) return [];
	const pace = Math.round(current.seconds / current.distanceKm);
	const usualPace = Math.round(usual);
	const diff = pace - usualPace;
	const shown = paceText(current.seconds, current.distanceKm);
	const usualShown = paceText(usual, 1);
	const count = similar.length;
	if (diff === 0) return [fill(TEXTS.paceSameLine, { pace: shown, usual: usualShown, count, noun })];
	const way = diff < 0 ? TEXTS.faster : TEXTS.slower;
	return [fill(TEXTS.paceLine, { pace: shown, diff: Math.abs(diff), way, usual: usualShown, count, noun })];
}

/** The heart rate line, against the usual heart rate of the similar sessions, to the beat. */
function hrFact(current: CurrentTraining, similar: readonly CurrentTraining[], noun: string): string[] {
	const usual = median(similar.flatMap((item) => (item.hr === undefined ? [] : [item.hr])));
	if (current.hr === undefined || usual === undefined) return [];
	const usualHr = Math.round(usual);
	const diff = current.hr - usualHr;
	const count = similar.length;
	if (diff === 0) return [fill(TEXTS.hrSameLine, { hr: current.hr, usual: usualHr, count, noun })];
	const way = diff < 0 ? TEXTS.lower : TEXTS.higher;
	return [fill(TEXTS.hrLine, { hr: current.hr, diff: Math.abs(diff), way, usual: usualHr, count, noun })];
}

/** The cardio facts: the distance, pace and heart rate against the similar sessions, or the one-of-your-first fact, or none. */
export function cardioFacts(current: CurrentTraining, similar: readonly CurrentTraining[]): string[] {
	if (similar.length === 0) return [];
	const noun = `${current.sport}s`;
	if (similar.length < SETTINGS.minSessions) return firstFact(noun);
	return [
		...distanceFact(current, similar, noun),
		...paceFact(current, similar, noun),
		...pace100Fact(current, similar, noun),
		...speedFact(current, similar, noun),
		...hrFact(current, similar, noun),
	];
}

/** The earlier sessions of an exercise that count: not this task's, done before this one, within the days limit, newest first. */
export function strengthSessionsOf(current: { task: string; at: string }, sessions: readonly StrengthSession[]): StrengthSession[] {
	const since = timeOf(current.at) - SETTINGS.days * DAY_MS;
	return sessions
		.filter((item) => item.task !== current.task && timeOf(item.at) < timeOf(current.at) && timeOf(item.at) >= since)
		.sort((a, b) => timeOf(b.at) - timeOf(a.at))
		.slice(0, SETTINGS.similar);
}

/** The reps of an exercise, added up over its sets, against the usual reps of its sessions (undefined when the sets have no reps). */
function repsFact(name: string, sets: readonly TrainingSet[], sessions: readonly StrengthSession[]): string[] {
	const usual = median(sessions.map((item) => item.reps));
	if (usual === undefined || !sets.some((set) => set.reps !== undefined)) return [];
	const reps = sets.reduce((sum, set) => sum + (set.reps ?? 0), 0);
	const count = sessions.length;
	const diff = reps - usual;
	if (diff === 0) return [fill(TEXTS.repsSameLine, { name, reps, usual, count })];
	return [fill(TEXTS.repsLine, { name, reps, diff: Math.abs(diff), way: diff > 0 ? TEXTS.more : TEXTS.less, usual, count })];
}

/** The hold line: the total seconds of an exercise's holds against the usual total of its sessions, in whole seconds. */
function holdFact(name: string, sets: readonly TrainingSet[], sessions: readonly StrengthSession[]): string[] {
	const held = sets.flatMap((set) => (set.seconds === undefined ? [] : [set.seconds]));
	const usual = median(sessions.flatMap((item) => (item.seconds === undefined ? [] : [item.seconds])));
	if (held.length === 0 || usual === undefined) return [];
	const total = Math.round(held.reduce((sum, seconds) => sum + seconds, 0));
	const usualTotal = Math.round(usual);
	const diff = total - usualTotal;
	const count = sessions.length;
	if (diff === 0) return [fill(TEXTS.holdSameLine, { name, seconds: total, usual: usualTotal, count })];
	return [fill(TEXTS.holdLine, { name, seconds: total, diff: Math.abs(diff), way: diff > 0 ? TEXTS.more : TEXTS.less, usual: usualTotal, count })];
}

/** The top load of an exercise against the usual top load of its sessions, to one decimal (undefined when there is no load to compare). */
function loadFact(name: string, sets: readonly TrainingSet[], sessions: readonly StrengthSession[]): string[] {
	const kgs = sets.flatMap((set) => (set.kg === undefined ? [] : [set.kg]));
	const usual = median(sessions.flatMap((item) => (item.kg === undefined ? [] : [item.kg])));
	if (kgs.length === 0 || usual === undefined) return [];
	const top = Math.max(...kgs);
	const diff = oneDecimal(top - usual);
	const count = sessions.length;
	if (diff === 0) return [fill(TEXTS.loadSameLine, { name, kg: numberText(top), usual: numberText(usual), count })];
	const way = diff > 0 ? TEXTS.more : TEXTS.less;
	return [fill(TEXTS.loadLine, { name, kg: numberText(top), diff: numberText(Math.abs(diff)), way, usual: numberText(usual), count })];
}

/** The reps and the top load of an exercise against the usual of its sessions: the reps are added up over the sets, the load is the top set. */
export function strengthFacts(name: string, sets: readonly TrainingSet[], sessions: readonly StrengthSession[]): string[] {
	if (sessions.length === 0) return [];
	if (sessions.length < SETTINGS.minSessions) return firstFact(`sessions of ${name}`);
	return [...repsFact(name, sets, sessions), ...holdFact(name, sets, sessions), ...loadFact(name, sets, sessions)];
}
