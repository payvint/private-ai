/**
 * Pause and resume (architecture, section 2). Both are a flag file in the live copy, not in the outbox, which the service
 * owns. The service reads the flag; its own sandbox can't change it. The flag holds nothing private.
 */
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG } from "../config.ts";

export function pauseFlag(live: string): string {
	return join(live, CONFIG.files.paused);
}

export function isPaused(live: string): boolean {
	return existsSync(pauseFlag(live));
}

export function setPaused(live: string, on: boolean): void {
	if (on) writeFileSync(pauseFlag(live), "paused\n");
	else rmSync(pauseFlag(live), { force: true });
}

/** The night flag (ticket 14): set by the nightly run (ticket 28) from its start until the morning report. While it is on, no
 * working notes go out. A flag file, like pause, so a restart keeps it. */
export function nightFlag(live: string): string {
	return join(live, CONFIG.files.night);
}

export function isNight(live: string): boolean {
	return existsSync(nightFlag(live));
}

export function setNight(live: string, on: boolean): void {
	if (on) writeFileSync(nightFlag(live), "night\n");
	else rmSync(nightFlag(live), { force: true });
}
