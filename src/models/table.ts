/**
 * The model table, read from config.json (architecture, section 8). It is checked when it is read: a row that names a
 * model or effort outside the scale, a default above its cap, or a bad limit stops the service at start rather than at a
 * call.
 */
import { withinCap, type Level, type Scale } from "../privacy/admit.ts";

export type Tools = "none" | "web";

export interface ClaudeEntry {
	side: "claude";
	model: string;
	effort: string;
	cap: Level;
	tools: Tools;
	maxTurns: number;
	maxBudgetUsd: number;
}

export type TableEntry = { side: "mac" } | ClaudeEntry;

export interface Table {
	entry(kind: string): TableEntry;
	kinds(): string[];
}

type Row = Record<string, unknown>;

function fail(kind: string, problem: string): never {
	throw new Error(`model table row ${kind}: ${problem}`);
}

function isRecord(value: unknown): value is Row {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The model and effort scale, smallest first, from the `models.claude` section of config.json. */
export function scaleFrom(raw: unknown): Scale {
	if (!isRecord(raw) || !Array.isArray(raw.order) || !Array.isArray(raw.efforts)) {
		throw new Error("models.claude needs order and efforts lists in config.json");
	}
	return { models: raw.order.map(String), efforts: raw.efforts.map(String) };
}

function inScale(value: unknown, order: readonly string[]): value is string {
	return typeof value === "string" && order.includes(value);
}

/** A level's model and effort, both in the scale. */
function levelOf(kind: string, value: unknown, scale: Scale, what: string): Level {
	if (!isRecord(value) || !inScale(value.model, scale.models) || !inScale(value.effort, scale.efforts)) {
		fail(kind, `${what} is not in the scale`);
	}
	return { model: value.model, effort: value.effort };
}

function positiveInteger(kind: string, value: unknown, what: string): number {
	if (typeof value !== "number" || !Number.isInteger(value) || value < 1) fail(kind, `${what} must be 1 or more`);
	return value;
}

function positiveNumber(kind: string, value: unknown, what: string): number {
	if (typeof value !== "number" || value <= 0) fail(kind, `${what} must be above 0`);
	return value;
}

function toolsOf(kind: string, value: unknown): Tools {
	if (value === "none" || value === "web") return value;
	return fail(kind, "tools must be none or web");
}

/** One Claude row, with its default inside its cap. */
function claudeRow(kind: string, row: Row, scale: Scale): ClaudeEntry {
	const level = levelOf(kind, row, scale, "default");
	const cap = levelOf(kind, row.cap, scale, "cap");
	if (!withinCap(level, cap, scale)) fail(kind, "the default is above its cap");
	return {
		side: "claude",
		...level,
		cap,
		tools: toolsOf(kind, row.tools),
		maxTurns: positiveInteger(kind, row.maxTurns, "maxTurns"),
		maxBudgetUsd: positiveNumber(kind, row.maxBudgetUsd, "maxBudgetUsd"),
	};
}

function entryOf(kind: string, row: unknown, scale: Scale): TableEntry {
	if (!isRecord(row)) fail(kind, "row must be an object");
	if (row.side === "mac") return { side: "mac" };
	if (row.side === "claude") return claudeRow(kind, row, scale);
	return fail(kind, "side must be mac or claude");
}

/** Reads and checks every row. A Mac row names no model: the local model is named in models.local. */
export function tableFrom(raw: unknown, scale: Scale): Table {
	if (!isRecord(raw)) throw new Error("models.table must be an object in config.json");
	const entries = new Map<string, TableEntry>();
	for (const [kind, row] of Object.entries(raw)) entries.set(kind, entryOf(kind, row, scale));
	return {
		entry(kind) {
			const entry = entries.get(kind);
			if (entry === undefined) throw new Error(`no model table row named ${kind}`);
			return entry;
		},
		kinds: () => [...entries.keys()],
	};
}
