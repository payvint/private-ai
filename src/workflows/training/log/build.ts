/**
 * Builds what a checked training message writes (ticket 17, round B and C): a log stores its training; a change stores the shown
 * training again with the new value and supersedes that training by its id; a removal supersedes it with none. Every sure write is made,
 * a message can store a run and a lift. An unsure item, and a distance with no unit, are the one question instead: they write nothing
 * until you answer, and a second question is said as not logged. This file is pure.
 */
import { CONFIG } from "../../../config.ts";
import type { CurrentTraining, Training } from "../../../store/trainings.ts";
import type { Field, Log, TrainingChecked } from "./check.ts";

/** A write the act step makes: a training stored, a shown training changed (its replacement), or one removed. A change and a removal name the training's id. */
export type TrainingWrite =
	| { do: "store"; at: string; training: Training }
	| { do: "change"; id: number; at: string; training: Training }
	| { do: "remove"; id: number; at: string };

/** A distance with no unit, held until you answer: the two readings, each a write (or none when the reading is out of range). */
export interface UnitEntry {
	do: "unit";
	amount: number;
	km?: TrainingWrite;
	min?: TrainingWrite;
}

/** What the reply asks: a confirmation of one write, or the unit of a number. */
export type TrainingQuestion = { kind: "confirm"; write: TrainingWrite } | { kind: "unit"; amount: number; entry: UnitEntry };

/** What the act step decided: the writes to make now, the one question (or none), and whether something was said as not logged. */
export interface TrainingPlan {
	writes: TrainingWrite[];
	question?: TrainingQuestion;
	extra: boolean;
}

/** A checked log as the training it stores (its values set only when present). */
export function trainingOfLog(log: Log): Training {
	return {
		sport: log.sport,
		sets: log.sets,
		...(log.distanceKm === undefined ? {} : { distanceKm: log.distanceKm }),
		...(log.seconds === undefined ? {} : { seconds: log.seconds }),
		...(log.hr === undefined ? {} : { hr: log.hr }),
		...(log.felt === undefined ? {} : { felt: log.felt }),
		words: log.words,
	};
}

/** The day a log is stored at: its own time when it names a past day, else the time the message was sent. */
function atOf(log: { at?: string }, sentAt: string): string {
	return log.at ?? sentAt;
}

/** A training's values without its task and time: what a change edits and stores again. */
type Values = Omit<CurrentTraining, "task" | "at">;

/** The change of each field: the training with the new value, or undefined when the training cannot take it (reps on a run, a whole number). */
const CHANGES: Record<Field, (training: Values, value: number) => Training | undefined> = {
	reps: (training, value) =>
		training.sport === "strength" && Number.isInteger(value) ? { ...training, sets: training.sets.map((set) => (set.reps === undefined ? set : { ...set, reps: value })) } : undefined,
	kg: (training, value) => (training.sport === "strength" ? { ...training, sets: training.sets.map((set) => ({ ...set, kg: value })) } : undefined),
	distance: (training, value) => (training.sport === "strength" ? undefined : { ...training, distanceKm: value }),
	time: (training, value) => (training.sport === "strength" ? undefined : { ...training, seconds: Math.round(value * 60) }),
	hr: (training, value) => (Number.isInteger(value) ? { ...training, hr: value } : undefined),
};

/** The training a change makes from the shown one: its field set to the value, or undefined when the training cannot take it. */
export function applyChange(old: CurrentTraining, field: Field, value: number): Training | undefined {
	const { task: _task, at: _at, ...values } = old;
	return CHANGES[field](values, value);
}

/** The two readings of a number with no unit: as kilometres, or as minutes. Each is undefined when its range does not allow it. */
export function unitEntryOf(item: Extract<TrainingChecked, { do: "ask" }>, sentAt: string): UnitEntry {
	const at = atOf(item.base, sentAt);
	const plausible = CONFIG.training.reader.plausible;
	const [kmLow = 0, kmHigh = 0] = plausible.km;
	const [minLow = 0, minHigh = 0] = plausible.minutes;
	const km = item.amount >= kmLow && item.amount <= kmHigh ? { do: "store" as const, at, training: { ...trainingOfLog(item.base), distanceKm: item.amount } } : undefined;
	const minutes = item.amount >= minLow && item.amount <= minHigh;
	const min = minutes ? { do: "store" as const, at, training: { ...trainingOfLog(item.base), seconds: Math.round(item.amount * 60) } } : undefined;
	return { do: "unit", amount: item.amount, ...(km === undefined ? {} : { km }), ...(min === undefined ? {} : { min }) };
}

/** A checked item's write, held for a question when it is unsure. Undefined when the item writes nothing. */
function writeOf(item: TrainingChecked, shown: Record<number, CurrentTraining>, sentAt: string): TrainingWrite | undefined {
	if (item.do === "log") return item.badDay ? undefined : { do: "store", at: atOf(item, sentAt), training: trainingOfLog(item) };
	if (item.do === "change") {
		const old = shown[item.record];
		const training = old === undefined ? undefined : applyChange(old, item.field, item.value);
		return old === undefined || training === undefined ? undefined : { do: "change", id: old.id, at: old.at, training };
	}
	if (item.do === "remove") {
		const old = shown[item.record];
		return old === undefined ? undefined : { do: "remove", id: old.id, at: old.at };
	}
	return undefined;
}

/** What planning builds up: the writes, the one held question, and whether something was said as not logged. */
interface Planning {
	writes: TrainingWrite[];
	question?: TrainingQuestion;
	extra: boolean;
}

/** Holds a question: the first one stands, and a later one is said as not logged. */
function hold(state: Planning, question: TrainingQuestion): void {
	if (state.question === undefined) state.question = question;
	else state.extra = true;
}

/** Adds one checked item to the plan: a question, a sure write, or nothing. */
function absorb(state: Planning, item: TrainingChecked, shown: Record<number, CurrentTraining>, sentAt: string): void {
	if (item.do === "ask") {
		const entry = unitEntryOf(item, sentAt);
		if (entry.km !== undefined || entry.min !== undefined) hold(state, { kind: "unit", amount: item.amount, entry });
		return;
	}
	const write = writeOf(item, shown, sentAt);
	if (write === undefined) return;
	if ("unsure" in item && item.unsure) {
		hold(state, { kind: "confirm", write });
		return;
	}
	state.writes.push(write);
}

/** Plans the writes of the checked items: every sure one now, the first question held, and the other questions said as not logged. */
export function planTraining(checked: readonly TrainingChecked[], shown: Record<number, CurrentTraining>, sentAt: string): TrainingPlan {
	const state: Planning = { writes: [], extra: false };
	for (const item of checked) absorb(state, item, shown, sentAt);
	return { writes: state.writes, ...(state.question === undefined ? {} : { question: state.question }), extra: state.extra };
}
