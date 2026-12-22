/**
 * The log of one checked training (ticket 17): a strength training with its sets, or a cardio session with its distance, time and
 * heart rate. Code's readings (training-hints.ts) win over the model's numbers, and a number that differs is named in `corrected`.
 * Pure: the checks that stop an action are in training-check.ts, which calls these once an action passes them.
 */
import { CONFIG } from "../config.ts";
import { clauseHintsOf, exerciseKey, secondsOf, type TrainingHint, trainingHints } from "./training-hints.ts";
import type { TrainingModelAction } from "./training-schema.ts";

/** One set of a checked log: its exercise, and its reps, load or hold when there are any. */
export interface LoggedSet {
	exercise: string;
	reps?: number;
	kg?: number;
	seconds?: number;
}

/** A checked log: one training, a strength training (its sets, with `sport` "strength") or a cardio session. */
export type Log = {
	do: "log";
	sport: string;
	sets: LoggedSet[];
	distanceKm?: number;
	seconds?: number;
	hr?: number;
	felt?: string;
	words: string;
	at?: string;
	badDay: boolean;
	day?: string;
	unsure: boolean;
	/** The public codes of the numbers code corrected, such as "reps_differ": code's reading is what is stored. */
	corrected: string[];
};

/** A number the model wrote with float noise is the number in the words, to 6 decimals. Not above zero is no number. */
export function cleanAmount(amount: number | undefined): number | undefined {
	if (amount === undefined) return undefined;
	const rounded = Number(amount.toFixed(6));
	return rounded > 0 ? rounded : undefined;
}

/** The kilometres a distance is, in its unit, or undefined when config has no such unit. */
export function kmOf(amount: number, unit: string): number | undefined {
	const factor = (CONFIG.training.distanceUnits as Record<string, number>)[unit];
	return factor === undefined ? undefined : amount * factor;
}

/** The hints that belong to one log: a strength log's exercise hints with its exercise's key, else the hints of the clause that holds
 * its sport word (or the only clause). Another log's words are not its own, so they give it no number. */
export function ownHints(text: string, exercise: string, sport: string): TrainingHint[] {
	if (exercise !== "") {
		const key = exerciseKey(exercise);
		return trainingHints(text).filter((hint) => hint.kind === "exercise" && exerciseKey(hint.name) === key);
	}
	const clauses = clauseHintsOf(text);
	if (clauses.length === 1) return clauses[0] ?? [];
	return clauses.find((hints) => hints.some((hint) => hint.kind === "sport" && hint.sport === sport)) ?? [];
}

/** The first hint of a kind, or undefined when code read none. */
export function hintOf<K extends TrainingHint["kind"]>(hints: TrainingHint[], kind: K): Extract<TrainingHint, { kind: K }> | undefined {
	return hints.find((hint): hint is Extract<TrainingHint, { kind: K }> => hint.kind === kind);
}

/** The sets count a log uses: one rep count with more than one set expands to that many sets, and a time with no reps is that many holds. Any other count is not used (ticket 17, eval part 1). */
export function setsUsed(action: TrainingModelAction): number | undefined {
	const sets = cleanAmount(action.sets);
	if (sets === undefined || sets <= 1) return undefined;
	const reps = (action.reps ?? []).filter((rep) => cleanAmount(rep) !== undefined);
	if (reps.length === 1) return Math.floor(sets);
	return reps.length === 0 && action.time !== undefined ? Math.floor(sets) : undefined;
}

/** The reps the model gave, expanded: one rep count with a used sets count is that many sets. */
export function repsOf(action: TrainingModelAction): number[] {
	const reps = (action.reps ?? []).filter((rep) => cleanAmount(rep) !== undefined);
	const sets = setsUsed(action);
	return reps.length === 1 && sets !== undefined ? Array.from({ length: sets }, () => reps[0] ?? 0) : reps;
}

/** True when both values are there and they differ by more than the tolerance: a value code or the model left out is no difference. */
function differs(model: number | undefined, code: number | undefined, tolerance = 0): boolean {
	return model !== undefined && code !== undefined && Math.abs(model - code) > tolerance;
}

/** The values of a cardio log that code reads: its hints win, a difference from the model's value is named, and a heart rate only the model gave is dropped. */
function cardioValues(action: TrainingModelAction, hints: TrainingHint[], km: number | undefined, seconds: number | undefined) {
	const hintDistance = hintOf(hints, "distance");
	const hintKm = hintDistance === undefined ? undefined : kmOf(hintDistance.amount, hintDistance.unit);
	const hintTime = hintOf(hints, "time");
	const hintHr = hintOf(hints, "hr");
	const modelHr = cleanAmount(action.hr);
	const corrected = [
		...(differs(km, hintKm, 1e-6) ? ["distance_differ"] : []),
		...(differs(seconds, hintTime?.seconds) ? ["time_differ"] : []),
		...(differs(modelHr, hintHr?.hr) ? ["hr_differ"] : []),
		...(modelHr !== undefined && hintHr === undefined ? ["hr_dropped"] : []),
	];
	return {
		km: hintKm ?? km,
		seconds: hintTime?.seconds ?? seconds,
		hr: hintHr?.hr,
		hintSport: hintOf(hints, "sport"),
		corrected,
	};
}

/** The sets of a strength log: one per rep, each with the load when there is one; holds with no reps are one set of their seconds each. */
function setsOf(exercise: string, reps: number[], kg: number | undefined, seconds: number | undefined, holds: number): LoggedSet[] {
	const load = kg === undefined ? {} : { kg };
	if (reps.length > 0) return reps.map((rep) => ({ exercise, reps: rep, ...load }));
	return Array.from({ length: holds }, () => ({ exercise, ...load, ...(seconds === undefined ? {} : { seconds }) }));
}

/** Whether two lists of reps are the same, in order. */
function sameReps(a: number[], b: number[]): boolean {
	return a.length === b.length && a.every((rep, index) => rep === b[index]);
}

/** The strength log: the sets from the model's reps, or from code's reading when code read reps. */
export function strengthLog(
	action: TrainingModelAction,
	exercise: string,
	hints: TrainingHint[],
	day: { at?: string; badDay: boolean; day?: string },
): Log {
	const hint = hintOf(hints, "exercise");
	const modelReps = repsOf(action);
	const reps = holdsRead(hint) ? [] : hint !== undefined && hint.reps.length > 0 ? hint.reps : modelReps;
	const modelKg = cleanAmount(action.kg);
	const modelSeconds = action.time === undefined ? undefined : secondsOf(action.time);
	const sets = setsOf(exercise, reps, hint?.kg ?? modelKg, hint?.seconds ?? modelSeconds, hint?.holds ?? holdsOf(action, reps, modelSeconds));
	const corrected = strengthCorrections(hint, modelReps, modelKg, modelSeconds);
	return { do: "log", sport: "strength", sets, words: action.quote, unsure: action.sure === false, corrected, ...day, ...feltOf(action) };
}

/** How many holds a log with no reps stands for: the model's sets when it gives a time and no reps, else one. */
function holdsOf(action: TrainingModelAction, reps: number[], seconds: number | undefined): number {
	return reps.length === 0 && seconds !== undefined ? (setsUsed(action) ?? 1) : 1;
}

/** True when code read holds for the exercise: its sets are code's holds, whatever reps the model gave (ticket 17, eval part 4). */
function holdsRead(hint: Extract<TrainingHint, { kind: "exercise" }> | undefined): boolean {
	return hint?.holds !== undefined;
}

/** The numbers of a strength log that differ from code's reading, by their public codes. */
function strengthCorrections(
	hint: Extract<TrainingHint, { kind: "exercise" }> | undefined,
	modelReps: number[],
	modelKg: number | undefined,
	modelSeconds: number | undefined,
): string[] {
	const repsDiffer = holdsRead(hint) ? modelReps.length > 0 : hint !== undefined && hint.reps.length > 0 && !sameReps(hint.reps, modelReps);
	return [
		...(repsDiffer ? ["reps_differ"] : []),
		...(differs(modelKg, hint?.kg, 0.01) ? ["kg_differ"] : []),
		...(differs(modelSeconds, hint?.seconds) ? ["seconds_differ"] : []),
	];
}

/** The cardio log: its values, with code's reading where code read them. */
export function cardioLog(
	action: TrainingModelAction,
	hints: TrainingHint[],
	km: number | undefined,
	seconds: number | undefined,
	sport: string,
	day: { at?: string; badDay: boolean; day?: string },
): Log {
	const values = cardioValues(action, hints, km, seconds);
	const hintSport = values.hintSport?.sport;
	const corrected = hintSport !== undefined && sport !== "" && hintSport !== sport ? [...values.corrected, "sport_differ"] : values.corrected;
	return {
		do: "log",
		sport: hintSport || sport,
		sets: [],
		...(values.km === undefined ? {} : { distanceKm: values.km }),
		...(values.seconds === undefined ? {} : { seconds: values.seconds }),
		...(values.hr === undefined ? {} : { hr: values.hr }),
		words: action.quote,
		unsure: action.sure === false,
		corrected,
		...day,
		...feltOf(action),
	};
}

/** How it felt, in your words, when the model wrote it. */
export function feltOf(action: TrainingModelAction): { felt?: string } {
	const felt = action.felt?.trim();
	return felt === undefined || felt === "" ? {} : { felt };
}
