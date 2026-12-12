/**
 * Shared settings of the spike (ticket 02): where its raw output goes, and the text it sends. Nothing here is private:
 * the canary is a made-up value, and the prompts say nothing about you.
 */
import { chmodSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The spike's raw output. It is git-ignored, and private: mode 0600 in folders of mode 0700 (CLAUDE.md). */
export const SPIKE_DIR = fileURLToPath(new URL("../../.spike", import.meta.url));
export const REQUEST_LOG = `${SPIKE_DIR}/requests.jsonl`;
/** The working folder of the query: empty, so that nothing in it reaches the request. */
export const EMPTY_CWD = `${SPIKE_DIR}/empty-cwd`;

export const CANARY = "canary-7c1e4f2a-spike";
export const SYSTEM_PROMPT = "You are a connectivity check. Answer with the single word OK.";
export const USER_PROMPT = `Connectivity check ${CANARY}. Reply with OK.`;

/** Creates the spike's folders with the modes the rules ask for. */
export function ensureSpikeDirs(): void {
	for (const dir of [SPIKE_DIR, EMPTY_CWD]) {
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		chmodSync(dir, 0o700);
	}
}
