/**
 * Runs a job on an interval: one run at a time, none while paused. A run that fails is handed to `onError`; the next tick tries
 * again. `stop` clears the timer and waits for the run in flight. The timer is unref'd, so it never keeps the process alive.
 */
export interface Ticker {
	pause(): void;
	resume(): void;
	stop(): Promise<void>;
}

export interface TickerOptions {
	everyMs: number;
	tick: () => Promise<unknown>;
	onError: (error: unknown) => void;
}

export function startTicker(options: TickerOptions): Ticker {
	let paused = false;
	let busy: Promise<void> | undefined;
	const run = (): void => {
		if (paused || busy !== undefined) return;
		busy = options.tick().then(
			() => undefined,
			(error: unknown) => options.onError(error),
		).finally(() => {
			busy = undefined;
		});
	};
	const timer = setInterval(run, options.everyMs);
	timer.unref();
	return {
		pause: () => {
			paused = true;
		},
		resume: () => {
			paused = false;
		},
		stop: async () => {
			clearInterval(timer);
			await busy;
		},
	};
}
