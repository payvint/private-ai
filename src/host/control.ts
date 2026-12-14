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
