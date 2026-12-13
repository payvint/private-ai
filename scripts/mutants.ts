/**
 * Mutation testing of named files (ADR 22): a quiet Stryker run and a short result to act on.
 *
 * Usage: npm run mutants -- [file.ts ...] [--show N]
 *
 * With no file, it mutates the critical core: the .ts files under src/ that checks.json's `include` and `mutate` both
 * match (today src/config.ts). `npm run check -- --mutation all` mutates the same files, as far as the tests cover them.
 *
 * For each file it prints the mutation score, the threshold, a verdict, the test files that import it, and the first N
 * mutants still alive, by line (default 15). The full list goes to reports/checks/survivors.txt and Stryker's own output
 * to reports/checks/stryker.log.
 *
 * `npm run check -- --mutation changed` mutates only the core files a branch changes; this script mutates the files it
 * is given, core or not. It shares Stryker's incremental file with the checks: mutants whose code and tests did not
 * change keep their result, except the static survivors of the named files, which are tested again.
 *
 * Exit codes: 0 every file reaches the threshold; 1 a file doesn't; 2 no usable result (bad arguments, no file to mutate,
 * a red test suite, a broken-off run).
 */
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type ChecksConfig, CONFIG_FILE, parseChecksConfig } from "./checks/config.ts";
import { matchesInclude } from "./checks/diff.ts";
import { type FileScore, type MutationReport, onlyFiles, reportScores, untestedSurvivors, withoutStaticSurvivors } from "./checks/mutation.ts";
import { REPORT_DIR, strykerArgs, tail } from "./checks/run.ts";
import { reaches, round1 } from "./checks/types.ts";

export interface MutantsOptions {
	files: string[];
	/** How many alive mutants to print per file. */
	show: number;
}

const USAGE = "usage: npm run mutants -- [file.ts ...] [--show N]";

export function parseMutantsArgs(argv: readonly string[]): MutantsOptions {
	const options: MutantsOptions = { files: [], show: 15 };
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i] as string;
		if (arg === "--show") options.show = count(argv[++i]);
		else if (arg.startsWith("-")) throw new Error(`unknown option ${arg}; ${USAGE}`);
		else options.files.push(arg);
	}
	return options;
}

function count(value: string | undefined): number {
	const parsed = Number(value);
	if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`--show takes a whole number; ${USAGE}`);
	return parsed;
}

/** The test files whose text names the file in an import or a mock. */
export function importingTests(file: string, tests: ReadonlyMap<string, string>): string[] {
	const stem = file.replace(/\.ts$/u, "").replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
	const pattern = new RegExp(`/${stem}(?:\\.ts|\\.js)?["']`, "u");
	return [...tests]
		.filter(([, text]) => pattern.test(text))
		.map(([path]) => path)
		.sort();
}

export function byLine(score: FileScore): FileScore["alive"] {
	return [...score.alive].sort((a, b) => a.line - b.line);
}

export function formatFile(score: FileScore, threshold: number, tests: readonly string[], show: number): string[] {
	const ok = reaches(score.score, threshold);
	const alive = byLine(score);
	const lines = [
		`${score.file}: ${ok ? "PASS" : `FAIL: below ${threshold}%`}`,
		`  score ${round1(score.score)}%: ${score.caught} caught, ${score.survived} survived, ${score.noCoverage} not reached by any test`,
		`  tests that import it: ${tests.length === 0 ? "none" : tests.join(", ")}`,
	];
	if (alive.length === 0) return [...lines, "  no mutant is alive"];
	const shown = alive.slice(0, show).map((mutant) => `    line ${mutant.line}: ${mutant.text}`);
	return [...lines, `  alive mutants by line (${shown.length} of ${alive.length}; all of them in ${join(REPORT_DIR, "survivors.txt")}):`, ...shown];
}

/** Every alive mutant, one per line, for the survivors file. */
export function survivorsText(scores: readonly FileScore[]): string {
	const head = ["# Mutants still alive, by file and line (scripts/mutants.ts).", "# Survived: tests run this code, and none fails when it changes. NoCoverage: no test runs this code."];
	const lines = scores.flatMap((score) => byLine(score).map((mutant) => `${score.file}:${mutant.line} ${mutant.text}`));
	return `${[...head, ...lines].join("\n")}\n`;
}

function testFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return testFiles(path);
		return entry.name.endsWith(".ts") ? [path] : [];
	});
}

function readJson(path: string): unknown {
	return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
}

const SKIPPED_FOLDERS = new Set(["node_modules", "reports", "coverage", "dist"]);

/** Every .ts file under dir, as a path relative to root. Folders whose name starts with a dot, and build and report folders, are skipped. */
export function sourceFiles(root: string, dir = root): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return entry.name.startsWith(".") || SKIPPED_FOLDERS.has(entry.name) ? [] : sourceFiles(root, path);
		return entry.isFile() && entry.name.endsWith(".ts") ? [relative(root, path)] : [];
	});
}

/** The critical core among the paths: those the checks include and mutation testing covers, sorted. */
export function coreFiles(paths: readonly string[], config: Pick<ChecksConfig, "include" | "mutate">): string[] {
	return paths.filter((path) => matchesInclude(path, config.include) && matchesInclude(path, config.mutate)).sort();
}

function main(argv: readonly string[]): number {
	const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
	const options = parseMutantsArgs(argv);
	const config = parseChecksConfig(readJson(join(root, CONFIG_FILE)));
	const named = options.files.map((file) => relative(root, resolve(root, file)));
	for (const file of named) {
		if (!existsSync(join(root, file))) throw new Error(`${file} does not exist`);
		if (!matchesInclude(file, config.include)) throw new Error(`${file} is not a file the checks cover (${config.include.join(", ")})`);
	}
	const files = named.length > 0 ? named : coreFiles(sourceFiles(root), config);
	if (files.length === 0) {
		console.log(`No file to mutate: no .ts file matches both ${config.include.join(", ")} and ${config.mutate.join(", ")} in checks.json. Name a file instead.`);
		return 2;
	}

	const reportDir = join(root, REPORT_DIR);
	mkdirSync(reportDir, { recursive: true });
	const mutated = (path: string) => files.includes(relative(root, resolve(root, path)));
	const incremental = join(root, REPORT_DIR, "stryker-incremental.json");
	if (existsSync(incremental)) writeFileSync(incremental, JSON.stringify(withoutStaticSurvivors(readJson(incremental) as MutationReport, mutated)));
	const reportPath = join(reportDir, "mutation.json");
	rmSync(reportPath, { force: true });
	const logPath = join(reportDir, "stryker.log");
	console.log(`Mutating ${files.join(", ")}${named.length === 0 ? " (the critical core)" : ""}. This can take minutes; Stryker's output goes to ${relative(root, logPath)}.`);
	const log = openSync(logPath, "w");
	const run = spawnSync("npx", strykerArgs(files), { cwd: root, stdio: ["ignore", log, log] });
	closeSync(log);
	if (run.status !== 0 || !existsSync(reportPath)) {
		const logText = existsSync(logPath) ? readFileSync(logPath, "utf8") : "(no log)";
		console.log(`Stryker stopped (exit ${run.status ?? run.signal}). The end of ${relative(root, logPath)}:\n${tail(logText, 25).join("\n")}`);
		console.log("A failing test stops Stryker: run `npx vitest run`, and fix the failures before mutating.");
		return 2;
	}

	const report = onlyFiles(readJson(reportPath) as MutationReport, mutated);
	const untested = untestedSurvivors(report, (path) => relative(root, resolve(root, path)));
	if (untested.length > 0) {
		console.log(`No usable result: no test ran against ${untested.length} survivors, for example:`);
		for (const { file, line, text } of untested.slice(0, 5)) console.log(`  ${file}:${line} ${text}`);
		console.log(`A run that was broken off leaves these. Delete ${join(REPORT_DIR, "stryker-incremental.json")} and run again; if they come back, a test file fails to load.`);
		return 2;
	}

	const scores = reportScores(report, (path) => relative(root, resolve(root, path)));
	const tests = new Map(testFiles(join(root, "test")).map((path) => [relative(root, path), readFileSync(path, "utf8")]));
	let failed = false;
	for (const file of files) {
		const score = scores.find((item) => item.file === file);
		if (!score) {
			console.log(`${file}: PASS (Stryker made no mutant of it)`);
			continue;
		}
		failed ||= !reaches(score.score, config.thresholds.mutation);
		for (const line of formatFile(score, config.thresholds.mutation, importingTests(file, tests), options.show)) console.log(line);
	}
	writeFileSync(join(reportDir, "survivors.txt"), survivorsText(scores));
	return failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	try {
		process.exitCode = main(process.argv.slice(2));
	} catch (error) {
		console.error((error as Error).message);
		process.exitCode = 2;
	}
}
