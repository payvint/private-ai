import { describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { CONFIG } from "../../../../../src/config.ts";
import type { Effects } from "../../../../../src/core/effects.ts";
import type { OpContext } from "../../../../../src/core/ops.ts";
import { actOp, replyOp } from "../../../../../src/workflows/training/plan/goal/act.ts";
import type { GoalInput } from "../../../../../src/workflows/training/plan/goal/reader.ts";
import { putMemory } from "../../../../../src/store/memory.ts";
import { GOAL_ID } from "../../../../../src/store/goal.ts";
import type { WorkflowDeps } from "../../../../../src/workflows/core/deps.ts";
import { testDatabase } from "../../../../channels/telegram/fakes.ts";

const TEXTS = CONFIG.training.texts;
const SENT = "2026-12-15T08:00:00.000Z";
const NOW = new Date(SENT);
const goal = { race: "5k", distanceKm: 5 };
const input: GoalInput = { chatId: 1, messageId: 10, text: "5k", message: "5k", sentAt: SENT, rule: "command" };

/** Effects that record each call. */
function recording() {
	const calls: Array<{ kind: string; args: unknown[] }> = [];
	const effects = {
		putFact: (...args: unknown[]) => calls.push({ kind: "putFact", args }),
		reply: async (...args: unknown[]) => {
			calls.push({ kind: "reply", args });
		},
		react: async (...args: unknown[]) => {
			calls.push({ kind: "react", args });
		},
	} as unknown as Effects;
	return { effects, calls };
}

describe("the act op: store, ask, or nothing", () => {
	it("a sure goal is stored, and nothing is asked", async () => {
		const { effects, calls } = recording();
		const context = { task: 1, input, step: "act", effects } as OpContext;
		const out = await actOp().run(context, { checked: { do: "store", goal } });
		expect(out).toEqual({ written: goal, question: null, pending: null });
		expect(calls).toEqual([{ kind: "putFact", args: [GOAL_ID, JSON.stringify(goal)] }]);
	});

	it("an unsure goal asks Yes or No about the goal", async () => {
		const { effects } = recording();
		const context = { task: 1, input, step: "act", effects } as OpContext;
		const out = (await actOp().run(context, { checked: { do: "ask", ask: "sure", goal } })) as { question: { choices: string[] }; pending: unknown; written: unknown };
		expect(out.question.choices).toEqual([CONFIG.weight.yesLabel, CONFIG.weight.noLabel]);
		expect(out.pending).toEqual({ kind: "sure", goal });
		expect(out.written).toBeNull();
	});

	it("a time with two readings asks for one of the two durations", async () => {
		const { effects } = recording();
		const context = { task: 1, input, step: "act", effects } as OpContext;
		const out = (await actOp().run(context, { checked: { do: "ask", ask: "time", goal, options: [6300, 105] } })) as { question: { choices: string[] }; pending: unknown };
		expect(out.question.choices).toEqual(["1 h 45 min", "1 min 45 s"]);
		expect(out.pending).toEqual({ kind: "time", goal, options: [6300, 105] });
	});

	it("nothing to store or ask leaves no question and writes nothing", async () => {
		const { effects, calls } = recording();
		const context = { task: 1, input, step: "act", effects } as OpContext;
		const out = await actOp().run(context, { checked: { do: "none", why: "no_reading" } });
		expect(out).toEqual({ written: null, question: null, pending: null });
		expect(calls).toEqual([]);
	});
});

describe("the reply op: what you are told", () => {
	let scratch: { db: DatabaseSync; remove: () => void } | undefined;
	const ensureScratch = () => {
		scratch ??= testDatabase();
		return scratch;
	};
	const reply = (checked: unknown, written: unknown, question: unknown, rule: GoalInput["rule"] = "command", db?: DatabaseSync) => {
		const { effects, calls } = recording();
		const deps = { db: db ?? ensureScratch().db, zone: "UTC", now: () => NOW } as unknown as WorkflowDeps;
		const context = { task: 1, input: { ...input, rule }, step: "reply", effects } as OpContext;
		return { calls, run: () => replyOp(deps).run(context, { checked, written, question }) };
	};

	it("show with no goal says there is none, and with a goal shows it", async () => {
		const empty = reply({ do: "show" }, null, null);
		expect(await empty.run()).toEqual({ asked: null, ask: null });
		const unanswered = CONFIG.training.brief.texts.fieldsUnanswered;
		expect(empty.calls).toEqual([{ kind: "reply", args: [{ chatId: 1, messageId: 10 }, `${TEXTS.goalNoneText}\n${unanswered}`] }]);

		const db = ensureScratch().db;
		putMemory(db, { id: GOAL_ID, kind: "fact", label: "private", at: SENT, body: JSON.stringify(goal) });
		const shown = reply({ do: "show" }, null, null, "command", db);
		await shown.run();
		expect(shown.calls[0]?.args[1]).toContain("5k");
	});

	it("a question asked in a comment is not asked again: the chat is told it is still unsure", async () => {
		const r = reply({ do: "ask", ask: "sure", goal }, null, { text: "Set?", choices: ["Yes", "No"] }, "comment");
		expect(await r.run()).toEqual({ asked: null, ask: null });
		expect(r.calls).toEqual([{ kind: "reply", args: [{ chatId: 1, messageId: 10 }, TEXTS.goalStillUnsureText] }]);
	});

	it("a question asked in a command gives the question, its choices and its deadline in minutes", async () => {
		const r = reply({ do: "ask", ask: "sure", goal }, null, { text: "Set?", choices: ["Yes", "No"] }, "command");
		expect(await r.run()).toEqual({
			asked: { question: "Set?" },
			ask: { question: "Set?", choices: ["Yes", "No"], deadline: NOW.getTime() + CONFIG.intake.answerMinutes * 60_000 },
		});
		expect(r.calls).toEqual([]);
	});

	it("a stored goal is told back with a success reaction", async () => {
		const r = reply({ do: "store", goal }, goal, null);
		await r.run();
		expect(r.calls.map((call) => call.kind)).toEqual(["reply", "react"]);
	});

	it("a bad day is named, and any other refusal says nothing was set", async () => {
		const bad = reply({ do: "none", why: "bad_day" }, null, null);
		await bad.run();
		expect(bad.calls[0]?.args[1]).toBe(TEXTS.goalBadDayText);

		const other = reply({ do: "none", why: "no_race" }, null, null);
		await other.run();
		expect(other.calls[0]?.args[1]).toBe(TEXTS.goalNotSetText);
	});
});
