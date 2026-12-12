/**
 * The checks' settings (ADR 22), from `scripts/checks/checks.json`: the commands, the files the checks cover, the
 * thresholds, and the critical core that mutation testing covers. Paths join the core as their folders appear.
 */

export interface ChecksConfig {
	/** Shell commands run before the tests, in order: each must exit 0 (the typecheck and the lint). */
	commands: Array<{ name: string; run: string }>;
	/** Files the coverage and CRAP checks cover: `dir/**\/*.ts` globs. */
	include: string[];
	/** The critical core: the files mutation testing covers. */
	mutate: string[];
	thresholds: { crap: number; coverage: number; mutation: number };
}

export const CONFIG_FILE = "scripts/checks/checks.json";

function fail(message: string): never {
	throw new Error(`checks.json: ${message}`);
}

function stringList(value: unknown, field: string): string[] {
	if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) fail(`${field} must be a list of strings`);
	return value;
}

function percent(value: unknown, field: string): number {
	if (typeof value !== "number" || !(value > 0) || value > 100) fail(`${field} must be a number above 0 and at most 100`);
	return value;
}

function commandList(value: unknown): ChecksConfig["commands"] {
	if (!Array.isArray(value)) fail("commands must be a list");
	return value.map((item, index) => {
		const { name, run } = (item ?? {}) as { name?: unknown; run?: unknown };
		if (typeof name !== "string" || typeof run !== "string") fail(`commands[${index}] needs a name and a run string`);
		return { name, run };
	});
}

export function parseChecksConfig(raw: unknown): ChecksConfig {
	if (!raw || typeof raw !== "object") fail("must be an object");
	const { commands, include, mutate, thresholds } = raw as Record<string, unknown>;
	const limits = (thresholds ?? {}) as Record<string, unknown>;
	if (typeof limits.crap !== "number" || !(limits.crap > 0)) fail("thresholds.crap must be a number above 0");
	return {
		commands: commandList(commands),
		include: stringList(include, "include"),
		mutate: stringList(mutate, "mutate"),
		thresholds: { crap: limits.crap, coverage: percent(limits.coverage, "thresholds.coverage"), mutation: percent(limits.mutation, "thresholds.mutation") },
	};
}
