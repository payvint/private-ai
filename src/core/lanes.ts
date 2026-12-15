/**
 * The two lanes (architecture, section 4; ADR 15). The local lane runs one step at a time; the Claude lane runs as many as
 * config.json allows. Within a lane the classes go in order (answers first, coding last), and oldest first within a
 * class. While exclusive mode is on (the nightly run), only jobs flagged nightly start.
 * A running step is never interrupted: exclusive mode and new arrivals only decide what starts next.
 */
import { CLASSES, type Klass, type Lane } from "./classes.ts";

export type { Klass, Lane };
export const LANES: readonly Lane[] = ["local", "claude"];

export type LaneLimits = Record<Lane, number>;

interface Job {
	klass: Klass;
	nightly: boolean;
	seq: number;
	/** The task whose step this is, when the step came from a task (the notes say which task waits). */
	owner: string | undefined;
	/** When the job was queued, in milliseconds on the lanes' clock. */
	queuedAt: number;
	start: () => void;
}

/** Runs work in a lane once a slot is free. The slot is released when the work settles, even when it fails. */
export class Lanes {
	private readonly waiting: Record<Lane, Job[]> = { local: [], claude: [] };
	private readonly running: Record<Lane, number> = { local: 0, claude: 0 };
	private readonly limits: LaneLimits;
	private seq = 0;
	private exclusive = false;
	private readonly now: () => number;
	private readonly onStart: ((owner: string) => void) | undefined;

	/** `onStart` is called when a step of an owner starts in its lane, before the step's work runs. */
	constructor(limits: LaneLimits, now: () => number = Date.now, onStart?: (owner: string) => void) {
		this.limits = limits;
		this.now = now;
		this.onStart = onStart;
	}

	run<T>(lane: Lane, klass: Klass, work: () => Promise<T>, nightly = false, owner?: string): Promise<T> {
		return new Promise<T>((resolve, reject) => {
			const start = (): void => {
				this.running[lane]++;
				if (owner !== undefined) this.onStart?.(owner);
				void this.execute(lane, work, resolve, reject);
			};
			this.waiting[lane].push({ klass, nightly, seq: this.seq++, owner, queuedAt: this.now(), start });
			this.pump();
		});
	}

	/** Whether exclusive mode is on: the nightly run holds the lanes for its own jobs. */
	isExclusive(): boolean {
		return this.exclusive;
	}

	/** When the task's step was queued, if it waits in a lane now (milliseconds on the lanes' clock). */
	queuedSince(owner: string): number | undefined {
		let since: number | undefined;
		for (const lane of LANES) {
			for (const job of this.waiting[lane]) {
				if (job.owner === owner && (since === undefined || job.queuedAt < since)) since = job.queuedAt;
			}
		}
		return since;
	}

	/** Turns exclusive mode on or off. It changes only what starts next, never a step that runs. */
	setExclusive(on: boolean): void {
		this.exclusive = on;
		this.pump();
	}

	status(lane: Lane): { waiting: number; running: number } {
		return { waiting: this.waiting[lane].length, running: this.running[lane] };
	}

	private async execute<T>(
		lane: Lane,
		work: () => Promise<T>,
		resolve: (value: T) => void,
		reject: (reason: unknown) => void,
	): Promise<void> {
		try {
			resolve(await work());
		} catch (error) {
			reject(error);
		} finally {
			this.running[lane]--;
			this.pump();
		}
	}

	private pump(): void {
		for (const lane of LANES) {
			while (this.running[lane] < this.limits[lane]) {
				const job = this.next(lane);
				if (job === undefined) break;
				job.start();
			}
		}
	}

	/** The job that starts next in a lane: the first in class order among those allowed now. */
	private next(lane: Lane): Job | undefined {
		const queue = this.waiting[lane];
		let best: number | undefined;
		for (let index = 0; index < queue.length; index++) {
			const job = queue[index];
			if (job === undefined || !this.eligible(job)) continue;
			const current = best === undefined ? undefined : queue[best];
			if (current === undefined || before(job, current)) best = index;
		}
		return best === undefined ? undefined : queue.splice(best, 1)[0];
	}

	private eligible(job: Job): boolean {
		return !this.exclusive || job.nightly;
	}
}

/** True when `a` starts before `b`: its class comes first, or the same class and it arrived first. */
export function before(a: Pick<Job, "klass" | "seq">, b: Pick<Job, "klass" | "seq">): boolean {
	const rank = CLASSES.indexOf(a.klass) - CLASSES.indexOf(b.klass);
	return rank === 0 ? a.seq < b.seq : rank < 0;
}
