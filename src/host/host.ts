/**
 * The service's entry (architecture, section 3). launchd starts it from `releases/current`. With `--check`, it loads the
 * release and opens a copy of the database in a temporary folder, so `npm run deploy` can test a release without touching
 * your data. Its errors print a short line only: the detail goes to the app log, which keeps codes and stack frames.
 */
import type { DatabaseSync } from "node:sqlite";
import { homedir, tmpdir } from "node:os";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG, paths } from "../config.ts";
import { openRuntimeFile } from "../core/runtime/durable.ts";
import { telegramIntake } from "../channels/telegram/intake.ts";
import { workflowsOf } from "../workflows/core/index.ts";
import { productionGateway } from "../models/wire.ts";
import { openDatabase } from "../store/database.ts";
import { openNutrition } from "../workflows/food/nutrition/search.ts";
import { questionLog } from "../store/questions.ts";
import { type HostOptions, type Nutrition, type RunningHost, startHost, type StopReason } from "./run.ts";
import { currentRelease, liveFolder, packageVersion } from "./release.ts";

/** Loads the database and the task file in a temporary folder, and removes it. Throws when either does not open. */
export async function checkRelease(): Promise<void> {
	const folder = mkdtempSync(join(tmpdir(), "private-ai-check-"));
	try {
		const db = openDatabase(join(folder, "check.db"));
		const runtime = await openRuntimeFile(join(folder, "check-tasks.db"), { kinds: [], questions: questionLog(db) });
		await runtime.close();
		db.close();
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/** The host's options from config.json and your home folder. The model is the one config.json names. */
export function hostOptions(release: string, version: string, home: string = homedir()): HostOptions {
	const p = paths(process.env, home);
	const local = CONFIG.models.local;
	return {
		paths: {
			live: liveFolder(home),
			database: p.database,
			tasks: p.tasks,
			backups: p.backups,
			logs: p.logs,
			adopted: join(p.data, CONFIG.files.adopted),
			outbox: p.outbox,
			agent: join(p.data, CONFIG.folders.agent),
			tmp: p.tmp,
		},
		release,
		version,
		model: { id: local.text, baseUrl: p.ollamaUrl, contextWindow: local.contextWindow, compactAt: local.contextWindow - local.reserveTokens },
		queuePort: CONFIG.network.localQueuePort,
		pollMs: CONFIG.service.pollMs,
		statusMs: CONFIG.service.statusMs,
		drainTimeoutMs: CONFIG.service.drainTimeoutMs,
		keepDays: CONFIG.logs.keepDays,
		now: () => new Date(),
		intake: (context) => telegramIntake(context, p),
		// The gateway is built on the first model step, so a host that runs none needs no Claude sign-in.
		workflows: (host) => workflowsOf(host, () => productionGateway(host.db, host.log, host.inLane, release)),
		nutrition: nutritionOf(p.nutrition),
	};
}

/**
 * The food list at `file` (ticket 16): opened read-only the first time it is asked, and kept open. Undefined, and nothing opened, while
 * the file does not exist, so the service starts without it.
 */
export function nutritionOf(file: string): Nutrition {
	let db: DatabaseSync | undefined;
	return {
		open: () => {
			if (db === undefined && existsSync(file)) db = openNutrition(file);
			return db;
		},
		close: () => {
			db?.close();
			db = undefined;
		},
	};
}

/** The release folder this file runs from: src/host/host.ts sits two levels below it. */
export function releaseRoot(): string {
	return fileURLToPath(new URL("../..", import.meta.url));
}

/** Starts the host on the given options, and resolves once it has stopped. Every stop exits 0, so launchd restarts it. */
export async function runService(options: HostOptions): Promise<StopReason> {
	const running: RunningHost = await startHost(options);
	return running.stopped;
}

/**
 * The entry point's work: `--check` gates a release; anything else runs the service. The release is the folder this code
 * was loaded from, not the pointer read now. If a deploy or rollback moved `current` while the code loaded, the two disagree,
 * so the host stops with an error, and launchd starts it again on the live release.
 */
export async function main(
	argv: readonly string[],
	home: string = homedir(),
	run: (options: HostOptions) => Promise<unknown> = runService,
	codeRoot: string = releaseRoot(),
): Promise<number> {
	if (argv.includes("--check")) {
		await checkRelease();
		return 0;
	}
	const release = basename(realpathSync(codeRoot));
	const current = currentRelease(join(liveFolder(home), CONFIG.folders.releases));
	if (current === undefined) throw new Error("no release is live");
	if (current !== release) throw new Error("this code is not the live release");
	await run(hostOptions(release, packageVersion(codeRoot), home));
	return 0;
}

/** Runs main and turns its failure into a short line and exit code 1. Errors detail stays in the app log. */
export async function entry(
	argv: readonly string[],
	home: string = homedir(),
	report: (line: string) => void = (line) => process.stderr.write(line),
): Promise<number> {
	try {
		return await main(argv, home);
	} catch {
		report("private-ai host: stopped at start, see the app log\n");
		return 1;
	}
}

if (process.env.PRIVATE_AI_HOST_IMPORT !== "1") {
	void entry(process.argv.slice(2)).then((code) => process.exit(code));
}
