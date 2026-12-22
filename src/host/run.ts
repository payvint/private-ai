/**
 * The service's run (architecture, sections 2 and 3). It starts what a release needs, in order, and runs until it is
 * told to stop: a new release (`current` points elsewhere), a signal, or a request. Stopping drains: it stops new intake,
 * waits a bounded time for the work in the lanes, then closes everything in reverse order. launchd restarts the host on
 * whatever `current` points at, so a new release takes effect as soon as the host exits and starts again.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { CONFIG } from "../config.ts";
import { openRuntimeFile } from "../core/runtime/durable.ts";
import type { Runtime } from "../core/runtime/types.ts";
import { serviceRole } from "../extension/service.ts";
import { type AppLog, openAppLog } from "../log/app-log.ts";
import { productionLanes } from "../models/queue-wire.ts";
import { startLocalQueue } from "../models/local-queue.ts";
import type { Ports } from "../workflows/core/deps.ts";
import { noWorkflows, type Workflows, type WorkflowHost } from "../workflows/core/index.ts";
import { type NotesHost, startNotes, stepStarted } from "../workflows/core/notes.ts";
import { openDatabase } from "../store/database.ts";
import { privateFolder } from "../store/files.ts";
import { questionLog } from "../store/questions.ts";
import { adoptRelease } from "./adopt.ts";
import { writeLocalModelFiles } from "./agent-files.ts";
import { isNight, isPaused } from "./control.ts";
import { currentRelease } from "./release.ts";
import { openSession } from "./pi-run.ts";
import { buildStatus, ErrorRing, recordingLog, writeStatus } from "./status.ts";

export interface HostPaths {
	/** ~/AI_Work/private-ai-live: the releases and the pause flag. */
	live: string;
	database: string;
	tasks: string;
	backups: string;
	logs: string;
	/** The adoption record, in your data folder. */
	adopted: string;
	/** The outbox, where the status is written. */
	outbox: string;
	/** The local model's folder: its files are written here at start. */
	agent: string;
	/** The service's temporary folder (TMPDIR in its launchd entry), made at start if it is missing. */
	tmp: string;
}

/** What an intake gets from the host, once the database and the task runtime are open. */
export interface IntakeContext {
	db: DatabaseSync;
	runtime: Runtime;
	log: AppLog;
	now: () => Date;
	/** The workflows' entry point for a message, and the reply port the intake fills in (`ports.notify`). */
	workflows: Workflows;
	ports: Ports;
}

/**
 * The intake the host pauses, resumes and stops: Telegram, from ticket 11. `stop` takes no new work and waits for the work in
 * flight; drain awaits it before anything closes.
 */
export interface Intake {
	pause(): void;
	resume(): void;
	stop(): Promise<void>;
}

export type IntakeFactory = (context: IntakeContext) => Promise<Intake>;

/** Until an intake is built, the host has none. */
const noIntake: IntakeFactory = async () => ({ pause: () => {}, resume: () => {}, stop: async () => {} });

/** The food list (ticket 16): `open` gives it read-only the first time it is asked, or undefined while there is none; `close` closes it. */
export interface Nutrition {
	open: () => DatabaseSync | undefined;
	close: () => void;
}

export interface HostOptions {
	paths: HostPaths;
	/** The release this host runs, by name. A new `current` makes the host stop. */
	release: string;
	version: string;
	model: { id: string; baseUrl: string; contextWindow: number; compactAt: number };
	/** The local queue's port. 0 picks a free one (tests). */
	queuePort: number;
	pollMs: number;
	statusMs: number;
	drainTimeoutMs: number;
	keepDays: number;
	now: () => Date;
	/** Builds the intake once the database and the runtime are open. Defaults to none. */
	intake?: IntakeFactory;
	/** Builds the task kinds the runtime runs, before it opens. Defaults to none. */
	workflows?: (host: WorkflowHost) => Workflows;
	/** The food list, when the host has one (ticket 16). Closed with the database. */
	nutrition?: Nutrition;
}

export type StopReason = "release" | "signal" | "requested";

export interface RunningHost {
	/** Resolves once the host has drained and closed everything. */
	stopped: Promise<StopReason>;
	stop(reason?: StopReason): void;
	/** The local queue's address, with the port it bound. */
	queueUrl: string;
}

const LANES = ["local", "claude"] as const;

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** True when the work ends within the time, false when the time runs out first. The timer is cleared either way. */
async function within(work: Promise<unknown>, timeoutMs: number): Promise<boolean> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<boolean>((resolve) => {
		timer = setTimeout(() => resolve(false), timeoutMs);
	});
	try {
		return await Promise.race([work.then(() => true), timeout]);
	} finally {
		clearTimeout(timer);
	}
}

/** Waits until no lane has work, or the time runs out. Returns whether the lanes went idle in time. */
async function waitIdle(lanes: ReturnType<typeof productionLanes>, timeoutMs: number): Promise<boolean> {
	const busy = (): boolean => LANES.some((lane) => lanes.status(lane).waiting + lanes.status(lane).running > 0);
	const deadline = Date.now() + timeoutMs;
	while (busy()) {
		if (Date.now() >= deadline) return false;
		await sleep(50);
	}
	return true;
}

export async function startHost(options: HostOptions): Promise<RunningHost> {
	const p = options.paths;
	const rawLog: AppLog = openAppLog({ dir: p.logs, outbox: p.outbox, now: options.now, keepDays: options.keepDays });
	// The service's temporary folder (TMPDIR in its launchd entry) is made again if it was removed.
	privateFolder(p.tmp);
	const ring = new ErrorRing();
	const log = recordingLog(rawLog, ring, () => options.now());
	const startedAt = options.now();
	const closers: Array<() => unknown> = [];
	try {
		adoptRelease({ database: p.database, tasks: p.tasks, backups: p.backups, adopted: p.adopted, release: options.release, now: options.now(), log });
		const db = openDatabase(p.database);
		closers.push(() => db.close());
		const nutrition = options.nutrition;
		if (nutrition !== undefined) closers.push(() => nutrition.close());
		// The notes hear when a queued step starts (set below, once the notes exist).
		let onStepStarted: (task: string) => void = () => undefined;
		const lanes = productionLanes(
			() => options.now().getTime(),
			(task) => onStepStarted(task),
		);
		const queue = await startLocalQueue({ lanes, upstream: options.model.baseUrl, port: options.queuePort });
		closers.push(() => queue.close());
		const ports: Ports = {};
		let open: Runtime | undefined;
		const workflows = (options.workflows ?? noWorkflows)({
			db,
			log,
			now: options.now,
			ports,
			runtime: () => {
				if (open === undefined) throw new Error("the task runtime is not open yet");
				return open;
			},
			inLane: (lane, klass, work, nightly, owner) => lanes.run(lane, klass, work, nightly, owner),
			nutrition: nutrition?.open,
		});
		const runtime = await openRuntimeFile(p.tasks, { kinds: [...workflows.kinds], questions: questionLog(db) });
		open = runtime;
		closers.push(() => runtime.close());
		// The notes (ticket 14) run on the same runtime and ports. Closed before the runtime, since they read it.
		const notesHost: NotesHost = {
			db,
			log,
			now: options.now,
			ports,
			runtime,
			queuedSince: (task) => lanes.queuedSince(task),
			exclusive: () => lanes.isExclusive(),
			night: () => isNight(p.live),
			config: CONFIG.notes,
			stepOf: workflows.stepOf,
		};
		const notes = startNotes(notesHost, CONFIG.notes.sweepMs);
		onStepStarted = (task) => stepStarted(notesHost, task);
		closers.push(() => notes.stop());
		mkdirSync(p.outbox, { recursive: true });
		writeLocalModelFiles(p.agent, { baseUrl: options.model.baseUrl, id: options.model.id, contextWindow: options.model.contextWindow, compactAt: options.model.compactAt });
		const session = await openSession(p.agent, options.model.id, serviceRole());
		closers.push(() => session.dispose());
		const intake = await (options.intake ?? noIntake)({ db, runtime, log, now: options.now, workflows, ports });

		let paused = isPaused(p.live);
		if (paused) {
			intake.pause();
			notes.pause();
		}
		let stopping: StopReason | undefined;
		let finish: (reason: StopReason) => void = () => {};
		const stopped = new Promise<StopReason>((resolve) => {
			finish = resolve;
		});
		const publish = (): void => {
			try {
				writeStatus(
					p.outbox,
					buildStatus({
						release: options.release,
						version: options.version,
						startedAt,
						now: options.now(),
						lanes: { local: lanes.status("local"), claude: lanes.status("claude") },
						paused,
						errors: ring.list(),
					}),
				);
			} catch (error) {
				log.write({ level: "error", component: "status", code: "status.write", error });
			}
		};
		const request = (reason: StopReason = "requested"): void => {
			if (stopping !== undefined) return;
			stopping = reason;
			void drain(reason);
		};
		const watch = setInterval(() => {
			const current = currentRelease(join(p.live, CONFIG.folders.releases));
			if (current !== undefined && current !== options.release) request("release");
			const now = isPaused(p.live);
			if (now !== paused) {
				paused = now;
				if (paused) {
					intake.pause();
					notes.pause();
				} else {
					intake.resume();
					notes.resume();
				}
			}
		}, options.pollMs);
		const statusTimer = setInterval(publish, options.statusMs);
		const onSignal = (): void => request("signal");
		process.on("SIGTERM", onSignal);
		process.on("SIGINT", onSignal);
		publish();

		const drain = async (reason: StopReason): Promise<void> => {
			clearInterval(watch);
			clearInterval(statusTimer);
			process.off("SIGTERM", onSignal);
			process.off("SIGINT", onSignal);
			log.write({ level: "info", component: "host", code: reason });
			try {
				if (!(await within(intake.stop(), options.drainTimeoutMs))) {
					log.write({ level: "warn", component: "host", code: "intake.timeout" });
				}
			} catch (error) {
				log.write({ level: "error", component: "host", code: "intake.stop", error });
			}
			if (!(await waitIdle(lanes, options.drainTimeoutMs))) {
				log.write({ level: "warn", component: "host", code: "drain.timeout" });
			}
			for (const close of closers.reverse()) {
				try {
					await close();
				} catch (error) {
					log.write({ level: "error", component: "host", code: "host.close", error });
				}
			}
			finish(reason);
		};

		return { stopped, stop: request, queueUrl: queue.url };
	} catch (error) {
		log.write({ level: "error", component: "host", code: "host.start", error });
		for (const close of closers.reverse()) {
			try {
				await close();
			} catch {
				// The start already failed; the first error is the one that matters.
			}
		}
		throw error;
	}
}
