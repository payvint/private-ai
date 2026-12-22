/**
 * The texts code writes about a training (ticket 17): the pace, the speed and the time, and the reply line for a stored training,
 * filled from the texts in config. Pace is per kilometre, speed per hour. This file is pure.
 */
import { CONFIG } from "../../config.ts";
import type { Training, TrainingSet } from "../../store/trainings.ts";

const TEXTS = CONFIG.training.texts;
/** The sports whose reply shows a pace per kilometre, a pace per 100 m, and a speed (config: training.pacePerKm, pacePer100m, speed). */
const PACE_SPORTS: readonly string[] = CONFIG.training.pacePerKm;
const PACE_100M_SPORTS: readonly string[] = CONFIG.training.pacePer100m;
const SPEED_SPORTS: readonly string[] = CONFIG.training.speed;

function pad2(value: number): string {
	return String(value).padStart(2, "0");
}

/** A config text with its {name} marks filled in from the values. */
function fill(template: string, values: Record<string, string>): string {
	return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}

/** The pace per kilometre, as minutes and seconds, to the second: "5:30". */
export function paceText(seconds: number, km: number): string {
	const total = Math.round(seconds / km);
	return `${Math.floor(total / 60)}:${pad2(total % 60)}`;
}

/** The speed in kilometres per hour, with one decimal: "21.8". */
export function speedText(seconds: number, km: number): string {
	return ((km * 3600) / seconds).toFixed(1);
}

/** A time as minutes and seconds ("55:00"), with hours too from one hour ("1:30:00"). */
export function timeText(seconds: number): string {
	const total = Math.round(seconds);
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const rest = total % 60;
	return hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(rest)}` : `${minutes}:${pad2(rest)}`;
}

/** A load in kilograms, to one decimal, without a trailing zero: "60", "62.5". */
function kgText(kg: number): string {
	return String(Math.round(kg * 10) / 10);
}

/** The seconds of holds: a count and the seconds when they are alike ("10 × 15 s"), else each listed ("60, 45 s"). */
function holdText(seconds: number[]): string {
	const first = seconds[0];
	if (seconds.length > 1 && seconds.every((value) => value === first)) return `${seconds.length} × ${first} s`;
	return `${seconds.join(", ")} s`;
}

/** One exercise of the reply and of the context: its sets as a count and reps when they are alike, else the reps listed; holds are their seconds. */
export function exerciseText(name: string, sets: TrainingSet[]): string {
	const kgs = new Set(sets.map((set) => set.kg));
	const loadText = kgs.size === 1 && sets[0]?.kg !== undefined ? fill(TEXTS.withKg, { kg: kgText(sets[0].kg) }) : "";
	const reps = sets.map((set) => set.reps);
	if (reps.every((value) => value === undefined)) {
		if (sets.every((set) => set.seconds === undefined)) return `${name}${loadText}`;
		return `${name} ${holdText(sets.map((set) => set.seconds ?? 0))}${loadText}`;
	}
	const same = reps.every((value) => value === reps[0]);
	const body =
		same && sets.length > 1
			? fill(TEXTS.exerciseSame, { name, sets: String(sets.length), reps: String(reps[0]) })
			: fill(TEXTS.exerciseList, { name, reps: reps.join(", ") });
	return `${body}${loadText}`;
}

/** The sets of a strength training, grouped by exercise in the order each first appears. */
export function groupsOf(sets: TrainingSet[]): Array<[string, TrainingSet[]]> {
	const groups = new Map<string, TrainingSet[]>();
	for (const set of sets) groups.set(set.exercise, [...(groups.get(set.exercise) ?? []), set]);
	return [...groups];
}

/** The reply's cardio part: distance, time, then the pace (run, walk, hike), the pace per 100 m (swim) or the speed (ride), and the heart rate. */
function cardioParts(training: Training): string {
	const km = training.distanceKm;
	const seconds = training.seconds;
	const distance = km === undefined ? "" : fill(TEXTS.distancePart, { km: km.toFixed(1) });
	const time = seconds === undefined ? "" : fill(TEXTS.timePart, { time: timeText(seconds) });
	let pace = "";
	if (km !== undefined && seconds !== undefined) {
		if (PACE_SPORTS.includes(training.sport)) pace = fill(TEXTS.pacePart, { pace: paceText(seconds, km) });
		// A pace per 100 m is the pace per km of ten times the distance: the seconds of each hundred metres.
		if (PACE_100M_SPORTS.includes(training.sport)) pace = fill(TEXTS.pace100Part, { pace: paceText(seconds, km * 10) });
		if (SPEED_SPORTS.includes(training.sport)) pace = fill(TEXTS.speedPart, { speed: speedText(seconds, km) });
	}
	const main = [distance, time, pace].filter((part) => part !== "").join(" ");
	const hr = training.hr === undefined ? "" : fill(TEXTS.hrPart, { hr: String(training.hr) });
	return [main, hr].filter((part) => part !== "").join(", ");
}

/** The reply line for a stored training: "Logged: pull ups 3 × 10." or "Logged: run 10.0 km in 55:00 (5:30 /km), HR 142.". */
export function trainingText(training: Training): string {
	if (training.sport === "strength") {
		const exercises = groupsOf(training.sets).map(([name, sets]) => exerciseText(name, sets));
		return fill(TEXTS.strengthLine, { exercises: exercises.join("; ") });
	}
	return fill(TEXTS.cardioLine, { sport: training.sport, parts: cardioParts(training) });
}
