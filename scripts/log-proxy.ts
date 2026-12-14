/**
 * The spike's logging proxy: the service's proxy (src/models/proxy.ts) writing each record to .spike/requests.jsonl, with
 * the upstream from config.json. Claude Code reaches it through ANTHROPIC_BASE_URL.
 */
import { appendFileSync, chmodSync } from "node:fs";
import { CONFIG } from "../src/config.ts";
import { type ProxyRecord, type RunningProxy, startRecordingProxy } from "../src/models/proxy.ts";
import { ensureSpikeDirs, REQUEST_LOG } from "./spike/shared.ts";

export type { RunningProxy };

function write(record: ProxyRecord): void {
	appendFileSync(REQUEST_LOG, `${JSON.stringify(record)}\n`, { mode: 0o600 });
	chmodSync(REQUEST_LOG, 0o600);
}

/** Starts the spike's proxy on a free port of this Mac, writing to the spike's request log. */
export function startProxy(): Promise<RunningProxy> {
	ensureSpikeDirs();
	return startRecordingProxy({
		upstreamHost: CONFIG.models.claude.upstreamHost,
		upstreamPort: CONFIG.models.claude.upstreamPort,
		secure: true,
		record: write,
	});
}
