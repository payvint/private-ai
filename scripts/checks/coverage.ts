/**
 * Statement coverage per file (ADR 22). A file passes when its coverage reaches the threshold.
 */
import { type CheckVerdict, type FileCoverage, type Finding, reaches, round1 } from "./types.ts";

export interface FileCoverageRow {
	file: string;
	statements: number;
	covered: number;
	/** In percent. A file with no statements counts as fully covered. */
	pct: number;
}

export function coverageRow(file: string, data: FileCoverage): FileCoverageRow {
	const hits = Object.values(data.s);
	const covered = hits.filter((count) => count > 0).length;
	return { file, statements: hits.length, covered, pct: hits.length === 0 ? 100 : (covered / hits.length) * 100 };
}

/** The finding for one file, or undefined when it passes. */
export function coverageFinding(row: FileCoverageRow, threshold: number): Finding | undefined {
	if (reaches(row.pct, threshold)) return undefined;
	return { file: row.file, rule: "coverage", message: `${row.covered} of ${row.statements} statements run (${round1(row.pct)}%); must be at least ${threshold}%` };
}

export function coverageCheck(rows: FileCoverageRow[], threshold: number): CheckVerdict {
	const findings = rows.flatMap((row) => coverageFinding(row, threshold) ?? []);
	const statements = rows.reduce((sum, row) => sum + row.statements, 0);
	const covered = rows.reduce((sum, row) => sum + row.covered, 0);
	const total = statements === 0 ? 100 : (covered / statements) * 100;
	return {
		check: "coverage",
		ok: findings.length === 0,
		summary: `${rows.length} files, ${round1(total)}% of statements; ${findings.length} below ${threshold}%`,
		findings,
	};
}
