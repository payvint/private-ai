/**
 * The training reader's context (ticket 17, round B): the current trainings, numbered, the message's hints, the chat, and the facts the
 * check uses. The trainings the model sees are the ones the context numbers; a number code did not show is none.
 */
import { CONFIG } from "../config.ts";
import { dayWord } from "../core/day.ts";
import type { Op, OpContext } from "../core/ops.ts";
import type { ShownTraining, TrainingFacts } from "../intake/training-check.ts";
import { trainingHints, type TrainingHint } from "../intake/training-hints.ts";
import { exerciseText, groupsOf } from "../intake/training-format.ts";
import { ageText, historyLines, recentHistory } from "../store/history.ts";
import { tasksOfMessage } from "../store/origins.ts";
import { kindOfTask } from "../store/tasks.ts";
import { type CurrentTraining, currentTrainings } from "../store/trainings.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import { op } from "./food-reader.ts";

/** The input the plan `training@1` starts with: the words, the message, when it was sent, and the question it asks (a comment). */
export interface TrainingInput {
	chatId: number;
	messageId: number;
	text: string;
	message: string;
	sentAt: string;
	replyTo?: number;
	rule: "command" | "reply" | "read" | "comment";
	/** The question the assistant asked, when your comment on it is this message. */
	asked?: string;
}

/** The header of the hints block, which the context has only when code read a number in the words. */
export const TRAINING_HINTS_HEADER = "Code's notes on the numbers in the words:";

/** The mark on the line of each training of the task you replied to: a message with several trainings marks all of them, and the model picks by the words. */
export const REPLIED_MARK = " (replied to)";

/** The clock of a time in the zone: hours and minutes. */
function clockOf(iso: string, zone: string | undefined): string {
	return new Intl.DateTimeFormat(CONFIG.time.locale, { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}

/** The exercises of a training as the model reads them: each exercise with its sets (as the reply writes them), or the cardio values of a session. */
function detailLines(training: CurrentTraining): string[] {
	if (training.sport !== "strength") {
		const parts = [
			training.distanceKm === undefined ? "" : `${training.distanceKm} km`,
			training.seconds === undefined ? "" : `${training.seconds} s`,
			training.hr === undefined ? "" : `HR ${training.hr}`,
		].filter((part) => part !== "");
		return [`   ${training.sport} ${parts.join(", ")}`.trimEnd()];
	}
	return groupsOf(training.sets).map(([name, sets]) => `   ${exerciseText(name, sets)}`);
}

/** The training lines the model reads: its number, its day and time, its age, and its exercises or session. */
export function trainingLines(trainings: readonly CurrentTraining[], replied: string | undefined, deps: WorkflowDeps): string[] {
	const now = deps.now();
	return trainings.flatMap((training, index) => {
		const you = training.task === replied ? REPLIED_MARK : "";
		const head = `#${index + 1} ${dayWord(training.at, now, deps.zone)} ${clockOf(training.at, deps.zone)} (${ageText(now.getTime() - Date.parse(training.at))})${you}`;
		return [head, ...detailLines(training)];
	});
}

/** The trainings as the checks read them, by number: the task, its time, its sport and its exercise names. */
export function factsTrainingsOf(trainings: readonly CurrentTraining[]): Record<number, ShownTraining> {
	return Object.fromEntries(
		trainings.map((training, index) => [
			index + 1,
			{ task: training.task, at: training.at, sport: training.sport, exercises: [...new Set(training.sets.map((set) => set.exercise))] },
		]),
	);
}

/** The trainings as the act reads them: the whole stored training, by number, so a change needs no read of the store. */
export function shownOf(trainings: readonly CurrentTraining[]): Record<number, CurrentTraining> {
	return Object.fromEntries(trainings.map((training, index) => [index + 1, training]));
}

/** One line per code's hint, in the words' order, from the words it was read from. */
function hintLine(hint: TrainingHint): string {
	const what = (() => {
		if (hint.kind === "exercise") return `${hint.name} ${hint.reps.join(", ")}${hint.kg === undefined ? "" : ` at ${hint.kg} kg`}`;
		if (hint.kind === "sport") return `sport ${hint.sport}`;
		if (hint.kind === "distance") return `${hint.amount} ${hint.unit}`;
		if (hint.kind === "time") return `${hint.seconds} s`;
		if (hint.kind === "hr") return `HR ${hint.hr}`;
		return `${hint.amount} (unit unknown)`;
	})();
	return `- ${what} (from "${hint.words}")`;
}

/** The first replied training's task, when the message replies to a training task the list still shows. */
function repliedTask(deps: WorkflowDeps, input: TrainingInput): string | undefined {
	if (input.replyTo === undefined) return undefined;
	return tasksOfMessage(deps.db, input.chatId, input.replyTo).find((task) => kindOfTask(deps.db, task) === "training@1");
}

/** Lower-cased, whitespace collapsed: two texts that differ only so are the same words. */
function normal(text: string): string {
	return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The whole context of one message: the trainings, the hints, the chat, the question, and the facts the checks use. */
export function contextOp(deps: WorkflowDeps): Op {
	return op({
		name: "training.context",
		label: "reading your recent trainings",
		where: "mac",
		inputs: { text: "private" },
		outputs: { needs: "private", facts: "private", shown: "private" },
		run: async (context: OpContext) => {
			const input = context.input as TrainingInput;
			const now = deps.now();
			const trainings = currentTrainings(deps.db, CONFIG.training.reader.records);
			const replied = repliedTask(deps, input);
			const hints = trainingHints(input.text);
			const whole = normal(input.message) === normal(input.text) ? [] : [["The whole message, for context only:", input.message].join("\n")];
			const history = historyLines(recentHistory(deps.db, input.chatId, { before: input.messageId, now }), now);
			const trainingText = trainings.length === 0 ? ["The person has no training logged yet."] : trainingLines(trainings, replied, deps);
			const needs = [
				["The person's current trainings, newest first:", ...trainingText].join("\n"),
				replied === undefined ? "The words are not a reply to a training." : "The person replied to a training in the list above.",
				...(hints.length === 0 ? [] : [[TRAINING_HINTS_HEADER, ...hints.map(hintLine)].join("\n")]),
				...whole,
				["Recent messages in this chat, oldest first:", ...(history.length === 0 ? ["none"] : history)].join("\n"),
				...(input.asked === undefined ? [] : [`The assistant asked the person this question: ${input.asked}. The person's comment on it is the last line of the words to read.`]),
			].join("\n\n");
			const facts: TrainingFacts = { message: input.message, words: input.text, trainings: factsTrainingsOf(trainings), sentAt: input.sentAt, zone: deps.zone };
			return { needs, facts, shown: shownOf(trainings) };
		},
	});
}
