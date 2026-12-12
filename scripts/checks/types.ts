/**
 * Shared shapes of the checks (ADR 22). A check is code: it reads files and reports a verdict. Nothing here calls a
 * model.
 */

/** One problem a check found: where, which rule, and a message a person or a model can act on. */
export interface Finding {
	file?: string;
	line?: number;
	rule: string;
	message: string;
}

/** The result of one check. `ok` is false when any finding breaks a rule. */
export interface CheckVerdict {
	check: string;
	ok: boolean;
	summary: string;
	findings: Finding[];
	durationMs?: number;
}

/** Coverage of one file, as `@vitest/coverage-v8` writes it in `coverage-final.json` (istanbul format). */
export interface Position {
	line: number;
	column: number | null;
}

export interface Range {
	start: Position;
	end: Position;
}

export interface FileCoverage {
	path: string;
	statementMap: Record<string, Range>;
	s: Record<string, number>;
	fnMap: Record<string, { name: string; decl: Range; loc: Range; line: number }>;
	f: Record<string, number>;
}

/**
 * Whether a percentage or a score reaches a limit. A value within 1e-9 below the limit counts: a score computed in
 * floating point can land a hair off.
 */
export function reaches(value: number, limit: number): boolean {
	return value + 1e-9 >= limit;
}

/** Formats a number for a message: at most one decimal. */
export function round1(value: number): number {
	return Math.round(value * 10) / 10;
}
