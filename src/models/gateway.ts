/**
 * The model gateway (ADR 10): the only path to a model. Every step is admitted (labels, caps, the monthly cap), runs in
 * its lane, has its output checked against its schema, and writes one call record, whether it succeeded, failed, threw
 * or was refused. A refusal names the item's position and label, never its text.
 */
import type { DatabaseSync } from "node:sqlite";
import type { Klass, Lane } from "../core/classes.ts";
import type { AppLog } from "../log/app-log.ts";
import { recordCall } from "../log/call-log.ts";
import { saveTexts } from "../store/context-texts.ts";
import { admit, type Level, type Scale } from "../privacy/admit.ts";
import { type ClaudeDeps, type ClaudeStep, runClaudeStep } from "./claude.ts";
import type { LocalClient } from "./ollama.ts";
import type { ProxyRecord } from "./proxy.ts";
import { checkAgainst, parseText } from "./schema.ts";
import { monthStart, spentSince } from "./spend.ts";
import type { ClaudeEntry, Table, TableEntry } from "./table.ts";
import type { Outcome, StepRequest, Tokens } from "./types.ts";

/** Runs work in a lane. Production passes the lanes (core/lanes.ts); without one, the work runs at once. */
export type LaneRunner = <T>(lane: Lane, klass: Klass, work: () => Promise<T>, nightly: boolean, owner?: string) => Promise<T>;

export interface GatewayOptions {
	db: DatabaseSync;
	table: Table;
	scale: Scale;
	monthlyCapUsd: number;
	/** The name of the local model, from models.local in config.json. */
	localModel: string;
	local: LocalClient;
	claude: ClaudeDeps;
	log: AppLog;
	now: () => Date;
	inLane?: LaneRunner;
	/** The running release's folder name, for the manifest. Tests may leave it out. */
	release?: string;
	/** The local model's settings as they are sent, for the manifest. */
	settings?: { reasoning?: string; maxTokens?: number };
}

/** What one call returned, before its output is checked. */
interface Attempt {
	provider: string;
	model: string;
	effort?: string;
	request: unknown;
	response: unknown;
	tokens: Tokens;
	cost: number;
	planUsage?: unknown;
	text: string;
	structured?: unknown;
	/** Why the call did not succeed. Undefined when it did. */
	failure?: string;
	/** Set when the budget was spent by the time the step got its slot: the step did not run. */
	refused?: string;
	/** The proxy's raw records of a Claude call. */
	raw?: { request: ProxyRecord[]; response: ProxyRecord[] };
}

const CLAUDE_PROVIDER = "claude-code-sdk";

const runNow: LaneRunner = (_lane, _klass, work) => work();

/** The model and effort a Claude step asks for: the plan's choice, or the table's own. */
function levelOf(entry: ClaudeEntry, asked: Level | undefined): Level {
	return asked ?? { model: entry.model, effort: entry.effort };
}

function labelsOf(step: StepRequest): string[] {
	return step.items.map((item) => item.label);
}

/** Whether the step may run now: its labels and cap, and the monthly cap as it stands at this moment. */
function admitNow(options: GatewayOptions, step: StepRequest, entry: TableEntry) {
	return admit({
		entry,
		items: step.items,
		asked: step.asked,
		scale: options.scale,
		spentThisMonth: spentSince(options.db, monthStart(options.now())),
		monthlyCapUsd: options.monthlyCapUsd,
	});
}

/** The record of a refused step: its labels and the level it asked for, never its text. */
function writeRefusal(options: GatewayOptions, step: StepRequest, level: Level, reason: string, startedAt: string): number {
	return recordCall(options.db, {
		task: step.task,
		step: step.step,
		side: "claude",
		mode: "claude",
		provider: CLAUDE_PROVIDER,
		model: level.model,
		effort: level.effort,
		request: null,
		cost: 0,
		startedAt,
		endedAt: options.now().toISOString(),
		labels: labelsOf(step),
		gatewayDecision: `refused: ${reason}`,
	});
}

async function localAttempt(options: GatewayOptions, step: StepRequest): Promise<Attempt> {
	const reply = await options.local({ model: options.localModel, items: step.items, schema: step.schema, temperature: step.temperature });
	return {
		provider: "ollama",
		model: options.localModel,
		request: reply.request,
		response: reply.response,
		tokens: reply.tokens,
		cost: 0,
		text: reply.text,
		failure: reply.truncated ? "the model ran out of output before it finished" : undefined,
	};
}

async function claudeAttempt(options: GatewayOptions, step: StepRequest, entry: ClaudeEntry): Promise<Attempt> {
	const level = levelOf(entry, step.asked);
	const claudeStep: ClaudeStep = { entry, level, items: step.items, schema: step.schema };
	const reply = await runClaudeStep(options.claude, claudeStep);
	return {
		provider: CLAUDE_PROVIDER,
		model: level.model,
		effort: level.effort,
		request: reply.request,
		response: reply.response,
		tokens: reply.tokens,
		cost: reply.cost,
		planUsage: reply.planUsage,
		text: reply.text,
		structured: reply.structured,
		failure: reply.failure,
		raw: {
			request: reply.proxy.filter((record) => record.kind === "request"),
			response: reply.proxy.filter((record) => record.kind === "response"),
		},
	};
}

/** A Claude step that runs once its slot is free, after the budget is checked again. */
async function claudeInSlot(options: GatewayOptions, step: StepRequest, entry: ClaudeEntry): Promise<Attempt> {
	const verdict = admitNow(options, step, entry);
	if (!verdict.ok) return { ...unrunAttempt(options, step, entry), refused: verdict.reason };
	return claudeAttempt(options, step, entry);
}

/** The Claude names of a call: its provider, and the model and effort it asked for. */
function claudeNames(entry: ClaudeEntry, step: StepRequest): { provider: string; model: string; effort: string } {
	const level = levelOf(entry, step.asked);
	return { provider: CLAUDE_PROVIDER, model: level.model, effort: level.effort };
}

/** A call that did not run (refused, or threw): its record names the model it would have used, and has no output. */
function unrunAttempt(options: GatewayOptions, step: StepRequest, entry: TableEntry): Attempt {
	const names = entry.side === "mac" ? { provider: "ollama", model: options.localModel } : claudeNames(entry, step);
	return { ...names, request: null, response: null, tokens: {}, cost: 0, text: "" };
}

/** A call that threw: its record says so, and it cost nothing that was reported. */
function threwAttempt(options: GatewayOptions, step: StepRequest, entry: TableEntry): Attempt {
	return { ...unrunAttempt(options, step, entry), failure: "the call threw" };
}

async function attemptOf(options: GatewayOptions, step: StepRequest, entry: TableEntry): Promise<Attempt> {
	const lane: Lane = entry.side === "mac" ? "local" : "claude";
	const inLane = options.inLane ?? runNow;
	const nightly = step.nightly === true;
	try {
		return await inLane(
			lane,
			step.klass,
			() => (entry.side === "mac" ? localAttempt(options, step) : claudeInSlot(options, step, entry)),
			nightly,
			step.task,
		);
	} catch (error) {
		options.log.write({ level: "error", component: "gateway", task: step.task, step: step.step, code: "call.threw", error });
		return threwAttempt(options, step, entry);
	}
}

/** The output of a call, checked against the step's schema. A step with no schema returns its text. */
function judge(attempt: Attempt, step: StepRequest, side: TableEntry["side"]): { ok: true; value: unknown } | { ok: false; reason: string } {
	if (attempt.failure !== undefined) return { ok: false, reason: attempt.failure };
	if (step.schema === undefined) return { ok: true, value: attempt.text };
	if (side === "mac") {
		const parsed = parseText(attempt.text);
		return parsed.ok ? checkAgainst(step.schema, parsed.value) : parsed;
	}
	if (attempt.structured === undefined) return { ok: false, reason: "the call returned no structured output" };
	return checkAgainst(step.schema, attempt.structured);
}

/** The settings a step was sent with: the local model's from config, or a Claude step's effort. */
function settingsOf(options: GatewayOptions, step: StepRequest, attempt: Attempt, side: TableEntry["side"]): Record<string, unknown> {
	const temperature = step.temperature ?? null;
	if (side !== "mac") return { temperature, reasoning: attempt.effort ?? null, maxTokens: null };
	return { temperature, reasoning: options.settings?.reasoning ?? null, maxTokens: options.settings?.maxTokens ?? null };
}

/** The step's manifest, with the release, the model and the settings sent. Undefined when the step has no manifest. */
function manifestOf(options: GatewayOptions, step: StepRequest, attempt: Attempt, side: TableEntry["side"]): unknown {
	if (step.manifest === undefined) return undefined;
	const settings = settingsOf(options, step, attempt, side);
	return { ...(step.manifest as Record<string, unknown>), release: options.release ?? null, model: attempt.model, settings };
}

function writeCall(options: GatewayOptions, step: StepRequest, entry: TableEntry, attempt: Attempt, startedAt: string, decision: string): number {
	const endedAt = options.now().toISOString();
	if (step.texts !== undefined) saveTexts(options.db, step.texts, endedAt);
	return recordCall(options.db, {
		task: step.task,
		step: step.step,
		side: entry.side === "mac" ? "mac" : "claude",
		mode: entry.side === "mac" ? "local" : "claude",
		provider: attempt.provider,
		model: attempt.model,
		effort: attempt.effort,
		request: attempt.raw === undefined ? attempt.request : { sent: attempt.request, raw: attempt.raw.request },
		response: attempt.raw === undefined ? attempt.response : { messages: attempt.response, raw: attempt.raw.response },
		tokens: attempt.tokens,
		cost: attempt.cost,
		planUsage: attempt.planUsage,
		startedAt,
		endedAt,
		manifest: manifestOf(options, step, attempt, entry.side),
		labels: labelsOf(step),
		gatewayDecision: decision,
	});
}

/** The tail of a step: its output checked, its record written, and what became of it. */
function finish(options: GatewayOptions, step: StepRequest, entry: TableEntry, attempt: Attempt, startedAt: string): Outcome {
	const checked = judge(attempt, step, entry.side);
	const decision = checked.ok ? "allowed" : `allowed; failed: ${checked.reason}`;
	const callId = writeCall(options, step, entry, attempt, startedAt, decision);
	if (!checked.ok) {
		options.log.write({ level: "error", component: "gateway", task: step.task, step: step.step, code: "call.failed" });
		return { status: "failed", reason: checked.reason, callId };
	}
	return { status: "done", value: checked.value, callId };
}

/** A local step reads private items, so it is never refused: it waits in the local lane, and its output is checked. */
async function runLocal(options: GatewayOptions, step: StepRequest, entry: TableEntry): Promise<Outcome> {
	const startedAt = options.now().toISOString();
	return finish(options, step, entry, await attemptOf(options, step, entry), startedAt);
}

/** A refusal: logged with its code, and recorded with the level the step asked for. */
function refused(options: GatewayOptions, step: StepRequest, entry: ClaudeEntry, reason: string, startedAt: string): Outcome {
	options.log.write({ level: "warn", component: "gateway", task: step.task, step: step.step, code: "gateway.refused" });
	return { status: "refused", reason, callId: writeRefusal(options, step, levelOf(entry, step.asked), reason, startedAt) };
}

/** A Claude step is admitted (labels, cap, monthly cap) before it runs; the monthly cap is checked again in its slot. */
async function runClaude(options: GatewayOptions, step: StepRequest, entry: ClaudeEntry): Promise<Outcome> {
	const startedAt = options.now().toISOString();
	const verdict = admitNow(options, step, entry);
	if (!verdict.ok) return refused(options, step, entry, verdict.reason, startedAt);
	const attempt = await attemptOf(options, step, entry);
	if (attempt.refused !== undefined) return refused(options, step, entry, attempt.refused, startedAt);
	return finish(options, step, entry, attempt, startedAt);
}

/** Runs one step through the gateway and returns what became of it. */
export async function runStep(options: GatewayOptions, step: StepRequest): Promise<Outcome> {
	const entry = options.table.entry(step.kind);
	return entry.side === "mac" ? runLocal(options, step, entry) : runClaude(options, step, entry);
}
