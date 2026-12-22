/**
 * The side effects of a step (ticket 41), for real and for a replay. Each call gets the next number in its step. A call whose
 * number is recorded already returns what it gave then, so a step that runs again does not store, send or start a second time.
 * The recording run does nothing: it lists each effect in order, for a replay that must not write.
 */
import type { EffectCall, Effects } from "../../core/effects.ts";
import type { TaskRef } from "../../core/runtime/types.ts";
import { findEffect, recordEffect } from "../../store/effects.ts";
import {
	recordMeal,
	setFoodDefault as setDefaultRow,
	supersedeMeal as supersedeMealRow,
} from "../../store/meals.ts";
import { insertMemoryVersion } from "../../store/memory.ts";
import { recordFeedback } from "../../store/feedback.ts";
import { recordWeight, supersedeRow } from "../../store/weights.ts";
import {
	insertTraining as insertTrainingRow,
	supersedeTraining as supersedeTrainingRow,
} from "../../store/trainings.ts";
import { transaction } from "../../store/transaction.ts";
import { labelOf, mark, say, startTask, summarize, type WorkflowDeps } from "./deps.ts";
import { formatKg } from "./text.ts";
import { closeWeight, kgOf } from "../weight/kg.ts";

/** The effects of one step of a task. Each method takes the next number in the step; a recorded one is not repeated. */
export function effectsFor(deps: WorkflowDeps, task: TaskRef, step: string): Effects {
	const id = String(task);
	let next = 0;
	const turn = () => {
		const key = { task: id, step, n: next };
		next += 1;
		return key;
	};
	const record = (key: ReturnType<typeof turn>, kind: string, result: string | null) =>
		recordEffect(deps.db, { ...key, kind, result, at: deps.now().toISOString() });
	// A step that runs again must make the same effects in the same order. One that does not (a model read it another way) fails
	// here, rather than skip a reply or repeat a write.
	const recorded = (key: ReturnType<typeof turn>, kind: string) => {
		const found = findEffect(deps.db, key);
		if (found !== undefined && found.kind !== kind) {
			throw new Error(`effects.mismatch: task ${id}, step ${step}, effect ${key.n} was ${found.kind}, now ${kind}`);
		}
		return found;
	};
	return {
		storeWeight(value, unit, at) {
			const key = turn();
			const done = recorded(key, "storeWeight");
			if (done !== undefined) return done.result ?? "";
			// The summary goes first: it is written once per task, so a close that runs again changes nothing. The row and its record
			// share one transaction.
			const kg = closeWeight(deps, task, value, unit, at);
			return transaction(deps.db, () => {
				recordWeight(deps.db, { task: id, at, kg: kgOf(value, unit) });
				record(key, "storeWeight", kg);
				return kg;
			});
		},
		supersedeWeight(rowTask, replacement) {
			const key = turn();
			if (recorded(key, "supersedeWeight") !== undefined) return;
			// The row and its record share one transaction, as the stored weight does.
			transaction(deps.db, () => {
				supersedeRow(deps.db, { by: id, rowTask, ...(replacement === undefined ? {} : { replacement }) });
				record(key, "supersedeWeight", null);
			});
		},
		storeMeal(at, items) {
			const key = turn();
			if (recorded(key, "storeMeal") !== undefined) return;
			transaction(deps.db, () => {
				recordMeal(deps.db, { task: id, at, items });
				record(key, "storeMeal", null);
			});
		},
		supersedeMeal(mealTask, replacement) {
			const key = turn();
			if (recorded(key, "supersedeMeal") !== undefined) return;
			// The row and its record share one transaction, as the stored weight does.
			transaction(deps.db, () => {
				supersedeMealRow(deps.db, { by: id, mealTask, ...(replacement === undefined ? {} : { replacement }) });
				record(key, "supersedeMeal", null);
			});
		},
		storeTraining(at, training) {
			const key = turn();
			if (recorded(key, "storeTraining") !== undefined) return;
			transaction(deps.db, () => {
				insertTrainingRow(deps.db, { task: id, at, training });
				record(key, "storeTraining", null);
			});
		},
		supersedeTraining(trainingId, replacement) {
			const key = turn();
			if (recorded(key, "supersedeTraining") !== undefined) return;
			transaction(deps.db, () => {
				supersedeTrainingRow(deps.db, { by: id, id: trainingId, ...(replacement === undefined ? {} : { replacement }) });
				record(key, "supersedeTraining", null);
			});
		},
		putFact(factId, body) {
			const key = turn();
			if (recorded(key, "putFact") !== undefined) return;
			transaction(deps.db, () => {
				insertMemoryVersion(deps.db, { id: factId, kind: "fact", body, label: "private", at: deps.now().toISOString() });
				record(key, "putFact", null);
			});
		},
		setFoodDefault(foodId, grams) {
			const key = turn();
			if (recorded(key, "setFoodDefault") !== undefined) return;
			transaction(deps.db, () => {
				setDefaultRow(deps.db, { foodId, grams, at: deps.now().toISOString() });
				record(key, "setFoodDefault", null);
			});
		},
		storeFeedback(entry) {
			const key = turn();
			if (recorded(key, "storeFeedback") !== undefined) return;
			transaction(deps.db, () => {
				recordFeedback(deps.db, entry);
				record(key, "storeFeedback", null);
			});
		},
		async reply(message, body) {
			const key = turn();
			if (recorded(key, "reply") !== undefined) return;
			await say(deps, task, message, body);
			record(key, "reply", null);
		},
		async react(message, emoji) {
			const key = turn();
			if (recorded(key, "react") !== undefined) return;
			await mark(deps, message, emoji);
			record(key, "react", null);
		},
		async startTask(kind, input, link) {
			const key = turn();
			const done = recorded(key, "startTask");
			if (done !== undefined) return Number(done.result);
			const started = await startTask(deps, kind, input, link);
			record(key, "startTask", String(started));
			return started;
		},
		summarize(body) {
			const key = turn();
			if (recorded(key, "summarize") !== undefined) return;
			summarize(deps, task, body);
			record(key, "summarize", null);
		},
	};
}

/** A recording run: nothing is written or sent. Each effect is listed in `calls`, in order, with the arguments it was given. */
export function recordingEffects(): { effects: Effects; calls: EffectCall[] } {
	const calls: EffectCall[] = [];
	let started = 0;
	const effects: Effects = {
		storeWeight(value, unit, at) {
			calls.push({ kind: "storeWeight", args: [value, unit, at] });
			return formatKg(kgOf(value, unit));
		},
		supersedeWeight(rowTask, replacement) {
			calls.push({ kind: "supersedeWeight", args: [rowTask, replacement] });
		},
		storeMeal(at, items) {
			calls.push({ kind: "storeMeal", args: [at, items] });
		},
		supersedeMeal(mealTask, replacement) {
			calls.push({ kind: "supersedeMeal", args: [mealTask, replacement] });
		},
		storeTraining(at, training) {
			calls.push({ kind: "storeTraining", args: [at, training] });
		},
		supersedeTraining(trainingId, replacement) {
			calls.push({ kind: "supersedeTraining", args: [trainingId, replacement] });
		},
		putFact(factId, body) {
			calls.push({ kind: "putFact", args: [factId, body] });
		},
		setFoodDefault(foodId, grams) {
			calls.push({ kind: "setFoodDefault", args: [foodId, grams] });
		},
		storeFeedback(entry) {
			calls.push({ kind: "storeFeedback", args: [entry] });
		},
		async reply(message, text) {
			calls.push({ kind: "reply", args: [message, text] });
		},
		async react(message, emoji) {
			calls.push({ kind: "react", args: [message, emoji] });
		},
		async startTask(kind, input, link) {
			calls.push({ kind: "startTask", args: [labelOf(kind), input, link] });
			started += 1;
			return started;
		},
		summarize(body) {
			calls.push({ kind: "summarize", args: [body] });
		},
	};
	return { effects, calls };
}
