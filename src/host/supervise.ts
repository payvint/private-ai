import { realpathSync } from "node:fs";
import { CONFIG } from "../config.ts";

/**
 * Keeps one child process running from the release that a link points at. When the link moves to another release, the
 * child is stopped and started from the new one. When the child exits on its own, it is started again after a pause.
 */

export interface Child {
	kill(signal: "SIGTERM"): unknown;
	on(event: "exit", listener: () => void): unknown;
}

export interface SuperviseOptions {
	/** The link, such as releases/current, whose target is the live release. */
	link: string;
	/** The command for a release folder. */
	command: (release: string) => string[];
	spawn: (command: string[]) => Child;
	/** The release the link points at now, or undefined while it is missing. */
	readTarget: (link: string) => string | undefined;
	pollMs?: number;
	restartMs?: number;
}

export interface Supervisor {
	stop(): void;
}

export function supervise(options: SuperviseOptions): Supervisor {
	const pollMs = options.pollMs ?? CONFIG.supervisor.pollMs;
	const restartMs = options.restartMs ?? CONFIG.supervisor.restartMs;
	let target = options.readTarget(options.link);
	let child: Child | undefined;
	let stopped = false;

	const start = (): void => {
		if (stopped || target === undefined) return;
		const running = options.spawn(options.command(target));
		child = running;
		running.on("exit", () => {
			if (child === running) setTimeout(start, restartMs);
		});
	};
	const switchTo = (next: string): void => {
		target = next;
		const old = child;
		child = undefined;
		old?.kill("SIGTERM");
		start();
	};
	const poll = (): void => {
		const next = options.readTarget(options.link);
		if (next !== undefined && next !== target) switchTo(next);
	};

	start();
	const timer = setInterval(poll, pollMs);
	return {
		stop(): void {
			stopped = true;
			clearInterval(timer);
			const running = child;
			child = undefined;
			running?.kill("SIGTERM");
		},
	};
}

/** The folder a link points at, resolved, or undefined while the link is missing or broken. */
export function realTarget(link: string): string | undefined {
	try {
		return realpathSync(link);
	} catch {
		return undefined;
	}
}
