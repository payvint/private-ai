/**
 * `npm run check` (ADR 22): the repository's checks, in order, with one verdict each.
 *
 *   1. the commands of checks.json: the typecheck and the lint;
 *   2. the tests, with V8 coverage;
 *   3. coverage per file, and CRAP per function, against the thresholds;
 *   4. with `--mutation changed|all`, mutation testing (Stryker) of the critical core: its changed files, or all of it.
 *
 * Usage: npm run check -- [--mutation skip|changed|all] [--base <git ref>]
 *
 * It prints a short summary: one line per check, and the findings. A failing command's last lines are shown; the full
 * output of each command goes to reports/checks/<name>.log. The verdicts go to reports/checks/verdicts.json.
 * Mutation runs reuse Stryker's results for mutants whose code and tests did not change, except the static survivors of
 * the files mutated, which are always tested again. Only the files mutated in a run are judged by it.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { CONFIG_FILE, type ChecksConfig, parseChecksConfig } from "./config.ts";
import { coverageCheck, coverageRow } from "./coverage.ts";
import { crapCheck, fileRows } from "./crap.ts";
import { addWholeFile, changedLines, matchesInclude } from "./diff.ts";
import { mutationCheck, type MutationReport, onlyFiles, reportScores, untestedSurvivors, withoutStaticSurvivors } from "./mutation.ts";
import type { CheckVerdict, FileCoverage } from "./types.ts";

export interface RunOptions {
	mutation: "changed" | "all" | "skip";
	/** The base of `changed`; default: the merge base with origin/main, else HEAD. */
	base?: string;
}

export function parseArgs(argv: readonly string[]): RunOptions {
	const options: RunOptions = { mutation: "skip" };
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === "--mutation") options.mutation = mutationMode(argv[++i]);
		else if (arg === "--base") options.base = requireValue(argv[++i], "--base");
		else throw new Error(`unknown argument: ${arg}; usage: npm run check -- [--mutation skip|changed|all] [--base <git ref>]`);
	}
	return options;
}

function mutationMode(value: string | undefined): RunOptions["mutation"] {
	if (value === "changed" || value === "all" || value === "skip") return value;
	throw new Error("--mutation takes skip, changed or all");
}

function requireValue(value: string | undefined, flag: string): string {
	if (!value) throw new Error(`${flag} needs a value`);
	return value;
}

/** What the runner needs from the outside: a shell and files. */
export interface RunDeps {
	root: string;
	/** Runs a command; returns its exit status and its output, standard output and errors together. */
	exec(command: string, args: readonly string[]): { status: number; output: string };
	read(path: string): string;
	exists(path: string): boolean;
	write(path: string, text: string): void;
	now(): number;
	log(line: string): void;
}

export const REPORT_DIR = join("reports", "checks");
/** How many of a failing command's last lines the summary shows. */
const TAIL_LINES = 30;

function timed(deps: RunDeps, run: () => CheckVerdict): CheckVerdict {
	const started = deps.now();
	const verdict = run();
	return { ...verdict, durationMs: deps.now() - started };
}

/** Terminal colour codes. */
const COLOUR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "gu");

/** The last lines of a command's output, without colours. */
export function tail(text: string, lines: number): string[] {
	return text.replace(COLOUR, "").trimEnd().split("\n").slice(-lines);
}

/** Runs a command, keeps its whole output in reports/checks/<name>.log, and shows its last lines when it fails. */
function commandVerdict(deps: RunDeps, name: string, run: string): CheckVerdict {
	const { status, output } = deps.exec("sh", ["-c", run]);
	const logFile = join(REPORT_DIR, `${name}.log`);
	deps.write(join(deps.root, logFile), output);
	if (status === 0) return { check: name, ok: true, summary: `${run}: passed`, findings: [] };
	const lines = tail(output, TAIL_LINES).map((line) => ({ rule: name, message: line }));
	return { check: name, ok: false, summary: `${run}: exit ${status}; the last lines follow, all of it in ${logFile}`, findings: lines };
}

export function vitestArgs(config: ChecksConfig): string[] {
	return [
		"vitest",
		"run",
		"--reporter=dot",
		"--coverage.enabled",
		"--coverage.provider=v8",
		"--coverage.reporter=json",
		`--coverage.reportsDirectory=${join(REPORT_DIR, "coverage")}`,
		...config.include.map((pattern) => `--coverage.include=${pattern}`),
	];
}

/** Coverage data per file, keyed by the path relative to the repository. */
export function readCoverage(deps: RunDeps): Map<string, FileCoverage> {
	const raw = JSON.parse(deps.read(join(deps.root, REPORT_DIR, "coverage", "coverage-final.json"))) as Record<string, FileCoverage>;
	return new Map(Object.entries(raw).map(([path, data]) => [relative(deps.root, path), data]));
}

/** The core files to mutate: those the tests cover, and with `changed`, only those changed since the base. */
export function mutationTargets(deps: RunDeps, config: ChecksConfig, options: RunOptions, covered: readonly string[]): string[] {
	const core = covered.filter((path) => matchesInclude(path, config.mutate));
	if (options.mutation === "all") return [...core].sort();
	const base = options.base ?? mergeBase(deps);
	const changed = changedLines(deps.exec("git", ["diff", "--unified=0", "--no-color", base]).output);
	const untracked = deps.exec("git", ["ls-files", "--others", "--exclude-standard"]).output.split("\n");
	for (const path of untracked.filter((item) => matchesInclude(item, config.mutate))) {
		addWholeFile(changed, path, deps.read(join(deps.root, path)).split("\n").length);
	}
	return [...changed.keys()].filter((path) => core.includes(path)).sort();
}

function mergeBase(deps: RunDeps): string {
	const found = deps.exec("git", ["merge-base", "HEAD", "origin/main"]);
	return found.status === 0 && found.output.trim() ? found.output.trim() : "HEAD";
}

/** Stryker's results by mutant, reused by the next run for mutants whose code and tests did not change. */
const INCREMENTAL_FILE = join(REPORT_DIR, "stryker-incremental.json");
/** The untested survivors a rejected report lists; a broken-off run can leave thousands. */
const UNTESTED_SHOWN = 10;

export function strykerArgs(files: readonly string[]): string[] {
	return ["stryker", "run", "stryker.config.json", "--mutate", files.join(","), "--incremental", "--incrementalFile", INCREMENTAL_FILE];
}

/** Drops the static survivors of the files about to be mutated from the incremental file, so that Stryker tests them again. */
export function forgetStaticSurvivors(deps: RunDeps, mutated: (path: string) => boolean): void {
	const path = join(deps.root, INCREMENTAL_FILE);
	if (deps.exists(path)) deps.write(path, JSON.stringify(withoutStaticSurvivors(JSON.parse(deps.read(path)) as MutationReport, mutated)));
}

function mutationVerdict(deps: RunDeps, config: ChecksConfig, options: RunOptions, covered: readonly string[]): CheckVerdict {
	const files = mutationTargets(deps, config, options, covered);
	if (files.length === 0) return { check: "mutation", ok: true, summary: `no ${options.mutation === "all" ? "" : "changed "}core file to mutate`, findings: [] };
	const mutated = (path: string) => files.includes(relative(deps.root, resolve(deps.root, path)));
	forgetStaticSurvivors(deps, mutated);
	const reportPath = join(deps.root, REPORT_DIR, "mutation.json");
	const run = commandVerdict(deps, "stryker", `npx ${strykerArgs(files).join(" ")}`);
	if (!run.ok || !deps.exists(reportPath)) return { ...run, check: "mutation", ok: false };
	// Stryker's report also holds the last results of the files it did not mutate: only this run's files are judged.
	const report = onlyFiles(JSON.parse(deps.read(reportPath)) as MutationReport, mutated);
	const untested = untestedSurvivors(report, (path) => relative(deps.root, resolve(deps.root, path)));
	if (untested.length > 0) {
		const causes = `a run broken off leaves such survivors (delete ${INCREMENTAL_FILE}, which keeps them, and run again); so does a mutant of code that runs on import when it makes the test files fail to load (move that code into a function)`;
		const findings = [{ rule: "mutation", message: causes }, ...untested.slice(0, UNTESTED_SHOWN).map(({ file, line, text }) => ({ file, line, rule: "untested-mutant", message: text }))];
		return { check: "mutation", ok: false, summary: `report not usable: no test ran against ${untested.length} of its survivors`, findings };
	}
	return mutationCheck(reportScores(report, (path) => relative(deps.root, resolve(deps.root, path))), config.thresholds.mutation);
}

export function formatVerdict(verdict: CheckVerdict, maxFindings = 30): string[] {
	const head = `${verdict.ok ? "PASS" : "FAIL"} ${verdict.check}: ${verdict.summary}${verdict.durationMs === undefined ? "" : ` (${Math.round(verdict.durationMs / 100) / 10} s)`}`;
	const lines = verdict.findings.slice(0, maxFindings).map((finding) => `  - ${finding.file ? `${finding.file}${finding.line ? `:${finding.line}` : ""} ` : ""}[${finding.rule}] ${finding.message}`);
	const more = verdict.findings.length > maxFindings ? [`  … ${verdict.findings.length - maxFindings} more in ${join(REPORT_DIR, "verdicts.json")}`] : [];
	return [head, ...lines, ...more];
}

/** Runs every check and returns the verdicts. Stops after a failed command or test run: later checks need them green. */
export function runChecks(deps: RunDeps, options: RunOptions): CheckVerdict[] {
	const config = parseChecksConfig(JSON.parse(deps.read(join(deps.root, CONFIG_FILE))));
	const verdicts: CheckVerdict[] = [];
	for (const command of config.commands) {
		const verdict = timed(deps, () => commandVerdict(deps, command.name, command.run));
		verdicts.push(verdict);
		if (!verdict.ok) return verdicts;
	}
	const tests = timed(deps, () => commandVerdict(deps, "tests", `npx ${vitestArgs(config).join(" ")}`));
	verdicts.push(tests);
	if (!tests.ok) return verdicts;
	const coverage = readCoverage(deps);
	const covered = [...coverage.keys()].filter((path) => matchesInclude(path, config.include));
	const coverageRows = covered.map((path) => coverageRow(path, coverage.get(path) as FileCoverage));
	const crapRows = covered.flatMap((path) => fileRows(path, deps.read(join(deps.root, path)), coverage.get(path) as FileCoverage));
	verdicts.push(timed(deps, () => coverageCheck(coverageRows, config.thresholds.coverage)));
	verdicts.push(timed(deps, () => crapCheck(crapRows, config.thresholds.crap)));
	if (options.mutation !== "skip") verdicts.push(timed(deps, () => mutationVerdict(deps, config, options, covered)));
	return verdicts;
}

export function nodeDeps(root: string): RunDeps {
	return {
		root,
		exec: (command, args) => {
			const result = spawnSync(command, [...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
			return { status: result.status ?? 1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
		},
		read: (path) => readFileSync(path, "utf8"),
		exists: (path) => existsSync(path),
		write: (path, text) => {
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, text);
		},
		now: () => Date.now(),
		log: (line) => console.log(line),
	};
}

/** Runs the checks, writes the verdicts and prints them; the exit code: 0 when every check passed, else 1. cli.ts calls it. */
export function main(argv: readonly string[], deps: RunDeps): number {
	const verdicts = runChecks(deps, parseArgs(argv));
	deps.write(join(deps.root, REPORT_DIR, "verdicts.json"), `${JSON.stringify(verdicts, null, 2)}\n`);
	for (const verdict of verdicts) for (const line of formatVerdict(verdict)) deps.log(line);
	return verdicts.every((verdict) => verdict.ok) ? 0 : 1;
}
