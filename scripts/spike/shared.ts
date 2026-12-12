/**
 * Shared settings of the spike (ticket 02): where its raw output goes, and the text it sends. Nothing here is private:
 * the canary is a made-up value, and the prompts say nothing about you.
 */
import { chmodSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The spike's raw output. It is git-ignored, and private: mode 0600 in folders of mode 0700 (CLAUDE.md). */
export const SPIKE_DIR = fileURLToPath(new URL("../../.spike", import.meta.url));
export const REQUEST_LOG = `${SPIKE_DIR}/requests.jsonl`;

const CONFIG_FILE = fileURLToPath(new URL("./config.json", import.meta.url));

export const CANARY = "canary-7c1e4f2a-spike";
export const SYSTEM_PROMPT = "You are a connectivity check. Answer with the single word OK.";
export const USER_PROMPT = `Connectivity check ${CANARY}. Reply with OK.`;

/** The model the spike calls. It is named in config.json, and it must be a Haiku model: the spike never calls a bigger one. */
export function spikeModel(): string {
	const config = JSON.parse(readFileSync(CONFIG_FILE, "utf8")) as { model?: unknown };
	if (typeof config.model !== "string" || !config.model.includes("haiku")) {
		throw new Error("scripts/spike/config.json must name a Haiku model");
	}
	return config.model;
}

/** Creates the spike's folder with the mode the rules ask for. */
export function ensureSpikeDirs(): void {
	mkdirSync(SPIKE_DIR, { recursive: true, mode: 0o700 });
	chmodSync(SPIKE_DIR, 0o700);
}

/**
 * A new, empty working folder for one query, in the system's temporary folder, outside your home folder. The working folder
 * reaches the request, so it must not hold your home folder's path (architecture section 8: "an empty folder").
 */
export function emptyCwd(): string {
	return mkdtempSync(join(tmpdir(), "private-ai-spike-"));
}
