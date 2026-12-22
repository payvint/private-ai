/**
 * The real workflow list (src/workflows/index.ts): the amendment of each task kind, and the input each workflow builds from a part of a
 * message the router gave, with and without your comment on the router's question.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Kind, LiveTask, Runtime } from "../../src/core/runtime/types.ts";
import type { ReadingInput } from "../../src/intake/router/reading.ts";
import type { Part } from "../../src/intake/router/schema.ts";
import { recordMessage } from "../../src/store/origins.ts";
import { createTask } from "../../src/store/tasks.ts";
import { workflowsOf } from "../../src/workflows/core/index.ts";
import type { PartHandler } from "../../src/workflows/core/module.ts";
import { foodWorkflow } from "../../src/workflows/food/index.ts";
import { WORKFLOWS } from "../../src/workflows/index.ts";
import { trainingWorkflow } from "../../src/workflows/training/index.ts";
import { weightWorkflow } from "../../src/workflows/weight/index.ts";
import { fakeLog, testDatabase } from "../channels/telegram/fakes.ts";

const SENT = "2026-12-15T08:00:00.000Z";
const NOW = "2026-12-15T09:00:00.000Z";

/** A runtime that records the label and input of each task it is asked to start, and runs none of them. */
function recordingRuntime() {
	const started: Array<{ kind: string; input: unknown }> = [];
	const runtime: Runtime = {
		async start(kind: Kind, input: unknown) {
			started.push({ kind: `${kind.name}@${kind.version}`, input });
			return 1000 + started.length;
		},
		async stop() {
			return "unknown";
		},
		async answer() {
			return "delivered";
		},
		async live(): Promise<LiveTask[]> {
			return [];
		},
		async close() {},
	};
	return { runtime, started };
}

describe("the amendments of the real list", () => {
	let scratch: ReturnType<typeof testDatabase>;

	beforeEach(() => {
		scratch = testDatabase();
	});

	afterEach(() => {
		scratch.remove();
	});

	it("each workflow's amendments, label to label: every weight to the reader, and food, training and goal to themselves", () => {
		const amends = Object.assign({}, ...WORKFLOWS.map((module) => module.amends ?? {}));
		expect(amends).toEqual({
			"weight@1": "weight@2",
			"weight@2": "weight@2",
			"weight-amend@1": "weight@2",
			"food@1": "food@1",
			"training@1": "training@1",
			"goal@1": "goal@1",
		});
	});

	it("a reply to a task of each kind starts its amendment, with the reply as its message; a trend or fields task is read again", async () => {
		const recorder = recordingRuntime();
		const workflows = workflowsOf(
			{ db: scratch.db, log: fakeLog(), now: () => new Date(NOW), ports: {}, runtime: () => recorder.runtime },
			() => {
				throw new Error("no gateway in this test");
			},
		);
		const labels = ["weight@1", "weight@2", "weight-amend@1", "food@1", "training@1", "goal@1", "trend@2", "fields@1"];
		const started: Record<string, string | undefined> = {};
		for (const [index, label] of labels.entries()) {
			const task = String(index + 1);
			createTask(scratch.db, { id: task, plan: { kind: label }, at: SENT });
			recordMessage(scratch.db, { chatId: 1, messageId: 100 + index, task, role: "reply", at: SENT });
			await workflows.take({ chatId: 1, messageId: 200 + index, text: "no, it was 12", command: undefined, replyTo: 100 + index, sentAt: SENT });
			started[label] = recorder.started[index]?.kind;
		}
		expect(started).toEqual({
			"weight@1": "weight@2",
			"weight@2": "weight@2",
			"weight-amend@1": "weight@2",
			"food@1": "food@1",
			"training@1": "training@1",
			"goal@1": "goal@1",
			"trend@2": "reading@1",
			"fields@1": "reading@1",
		});
		expect(recorder.started[5]?.input).toEqual({ chatId: 1, messageId: 205, text: "no, it was 12", message: "no, it was 12", sentAt: SENT, replyTo: 105, rule: "reply" });
	});
});

describe("the input a workflow builds from the router's part", () => {
	const input: ReadingInput = { chatId: 1, messageId: 10, text: "70 kg and 2 eggs, ran 5 km", sentAt: SENT };
	const now = () => new Date(NOW);

	/** The task a handler gives for a part of the message above, with your comment when there is one. */
	function startOf(handler: PartHandler | undefined, part: Part, comment?: string, reading: ReadingInput = input) {
		return handler?.({ input: reading, comment, now, part });
	}

	it("a weight part starts the reader with its words; your comment goes with the words, and the rule stays read", () => {
		const part: Part = { kind: "weight", text: "70 kg" };
		const handler = weightWorkflow.parts?.weight;
		expect(startOf(handler, part)).toEqual({ kind: "weight@2", input: { chatId: 1, messageId: 10, text: "70 kg", message: input.text, sentAt: SENT, rule: "read" } });
		expect(startOf(handler, part, "it was 71")).toEqual({
			kind: "weight@2",
			input: { chatId: 1, messageId: 10, text: "70 kg\nit was 71", message: input.text, sentAt: SENT, rule: "read" },
		});
	});

	it("a food part starts the food plan with its words; with your comment the words carry it, and the rule is comment", () => {
		const part: Part = { kind: "food", text: "2 eggs" };
		const handler = foodWorkflow.parts?.food;
		expect(startOf(handler, part)).toEqual({ kind: "food@1", input: { chatId: 1, messageId: 10, text: "2 eggs", message: input.text, sentAt: SENT, rule: "read" } });
		expect(startOf(handler, part, "boiled")).toEqual({
			kind: "food@1",
			input: { chatId: 1, messageId: 10, text: "2 eggs\nboiled", message: input.text, sentAt: SENT, rule: "comment" },
		});
	});

	it("a training part starts the training plan with its words; with your comment the words carry it, and the rule is comment", () => {
		const part: Part = { kind: "training", text: "ran 5 km" };
		const handler = trainingWorkflow.parts?.training;
		expect(startOf(handler, part)).toEqual({ kind: "training@1", input: { chatId: 1, messageId: 10, text: "ran 5 km", message: input.text, sentAt: SENT, rule: "read" } });
		expect(startOf(handler, part, "in 30 min")).toEqual({
			kind: "training@1",
			input: { chatId: 1, messageId: 10, text: "ran 5 km\nin 30 min", message: input.text, sentAt: SENT, rule: "comment" },
		});
	});

	it("a message with no send time, as a reading started before ticket 39 has, is timed by the clock", () => {
		const old: ReadingInput = { chatId: 1, messageId: 10, text: "70 kg" };
		const part: Part = { kind: "weight", text: "70 kg" };
		expect(startOf(weightWorkflow.parts?.weight, part, undefined, old)?.input).toMatchObject({ sentAt: NOW });
		expect(startOf(foodWorkflow.parts?.food, { kind: "food", text: "70 kg" }, undefined, old)?.input).toMatchObject({ sentAt: NOW });
		expect(startOf(trainingWorkflow.parts?.training, { kind: "training", text: "70 kg" }, undefined, old)?.input).toMatchObject({ sentAt: NOW });
	});

	it("a question is the trend's only when it asks about the weight trend", () => {
		const handler = weightWorkflow.parts?.["question or request"];
		const ask: ReadingInput = { chatId: 1, messageId: 10, text: "how's my weight going?", sentAt: SENT };
		expect(startOf(handler, { kind: "question or request", text: "how's my weight going?" }, undefined, ask)).toEqual({
			kind: "trend@2",
			input: { chatId: 1, messageId: 10, text: "how's my weight going?", sentAt: SENT },
		});
		expect(startOf(handler, { kind: "question or request", text: "make me a plan" }, undefined, ask)).toBeUndefined();
	});
});
