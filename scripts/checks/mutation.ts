/**
 * Mutation testing results (ADR 22), read from Stryker's JSON report. Only the critical core is mutated, and a file
 * passes when its score reaches the threshold.
 *
 * The score is caught / (caught + survived + not reached), where caught counts killed mutants and timeouts. Mutants
 * that do not compile or are ignored do not count.
 */
import { type CheckVerdict, type Finding, reaches, round1 } from "./types.ts";

export interface Mutant {
	mutatorName: string;
	replacement?: string;
	status: string;
	/** The tests run against the mutant. */
	testsCompleted?: number;
	/** Code that runs as its module loads, such as a constant: no test covers it in particular. */
	static?: boolean;
	location: { start: { line: number; column: number }; end: { line: number; column: number } };
}

export interface MutationReport {
	files: Record<string, { source: string; mutants: Mutant[] }>;
}

export interface FileScore {
	file: string;
	caught: number;
	survived: number;
	noCoverage: number;
	/** In percent; 100 when no mutant counts. */
	score: number;
	/** Survived and not-reached mutants, with their code. */
	alive: Array<{ line: number; text: string }>;
}

const CAUGHT = new Set(["Killed", "Timeout"]);
const ALIVE = new Set(["Survived", "NoCoverage"]);

/** The source text a mutant replaces, on one line. */
export function originalText(source: string, mutant: Mutant): string {
	const lines = source.split("\n");
	const { start, end } = mutant.location;
	const slice = lines.slice(start.line - 1, end.line);
	if (slice.length === 0) return "";
	slice[slice.length - 1] = (slice[slice.length - 1] as string).slice(0, end.column - 1);
	slice[0] = (slice[0] as string).slice(start.column - 1);
	return slice.join(" ").replace(/\s+/gu, " ").trim();
}

export function fileScore(file: string, source: string, mutants: Mutant[]): FileScore {
	const caught = mutants.filter((mutant) => CAUGHT.has(mutant.status)).length;
	const survived = mutants.filter((mutant) => mutant.status === "Survived").length;
	const noCoverage = mutants.filter((mutant) => mutant.status === "NoCoverage").length;
	const counted = caught + survived + noCoverage;
	const alive = mutants
		.filter((mutant) => ALIVE.has(mutant.status))
		.map((mutant) => ({ line: mutant.location.start.line, text: `${mutant.status} ${mutant.mutatorName}: ${originalText(source, mutant).slice(0, 100)} -> ${(mutant.replacement ?? "").replace(/\s+/gu, " ").slice(0, 80)}` }));
	return { file, caught, survived, noCoverage, score: counted === 0 ? 100 : (caught / counted) * 100, alive };
}

/**
 * Survivors that no test ran against. Stryker records a mutant as survived when no test fails, also when none ran: when
 * the run's sandbox is deleted while it runs, and when a mutant breaks code that runs as its module is imported, so that
 * every test file importing it fails to load. Such a report would pass broken results off as real survivors, and its incremental
 * file would hand them to every later run.
 */
export function untestedSurvivors(report: MutationReport, relativeTo: (path: string) => string = (path) => path): Array<{ file: string; line: number; text: string }> {
	return Object.entries(report.files).flatMap(([path, data]) =>
		data.mutants
			.filter((mutant) => mutant.status === "Survived" && mutant.testsCompleted === 0)
			.map((mutant) => ({ file: relativeTo(path), line: mutant.location.start.line, text: `${mutant.mutatorName}: ${originalText(data.source, mutant)} -> ${mutant.replacement ?? ""}` })),
	);
}

/**
 * An incremental report without the static survivors of the files `retest` accepts, the files of the coming run.
 * Stryker tests a survivor again only when a test that covers it is new or changed, and no test covers a static mutant
 * in particular: without this, it would stay survived after a test that kills it is added. Other files keep theirs:
 * Stryker passes on the results of the files it does not mutate as they are, and would pass them on without these.
 */
export function withoutStaticSurvivors<T extends MutationReport>(report: T, retest: (path: string) => boolean): T {
	const files = Object.entries(report.files).map(([path, data]) => [path, retest(path) ? { ...data, mutants: data.mutants.filter((mutant) => !(mutant.static && ALIVE.has(mutant.status))) } : data]);
	return { ...report, files: Object.fromEntries(files) };
}

/** The report with only the files `keep` accepts. */
export function onlyFiles<T extends MutationReport>(report: T, keep: (path: string) => boolean): T {
	return { ...report, files: Object.fromEntries(Object.entries(report.files).filter(([path]) => keep(path))) };
}

/** One score per file of the report, with paths relative to the repository. */
export function reportScores(report: MutationReport, relativeTo: (path: string) => string): FileScore[] {
	return Object.entries(report.files).map(([path, data]) => fileScore(relativeTo(path), data.source, data.mutants));
}

function scoreFindings(score: FileScore, threshold: number): Finding[] {
	if (reaches(score.score, threshold)) return [];
	const head: Finding = { file: score.file, rule: "mutation-score", message: `mutation score ${round1(score.score)}% (${score.survived} survived, ${score.noCoverage} not reached); must be at least ${threshold}%` };
	return [head, ...score.alive.map((mutant) => ({ file: score.file, line: mutant.line, rule: "surviving-mutant", message: mutant.text }))];
}

export function mutationCheck(scores: FileScore[], threshold: number): CheckVerdict {
	const findings = scores.flatMap((score) => scoreFindings(score, threshold));
	const failing = new Set(findings.map((finding) => finding.file)).size;
	return {
		check: "mutation",
		ok: findings.length === 0,
		summary: `${scores.length} files mutated; ${failing} below ${threshold}%`,
		findings,
	};
}
