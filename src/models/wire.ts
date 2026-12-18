/**
 * The production wiring of the model gateway, built from config.json and the environment. Only this file reads the login
 * user from the environment. Tests build their own options with fakes.
 */
import { rmSync } from "node:fs";
import { homedir } from "node:os";
import type { DatabaseSync } from "node:sqlite";
import { CONFIG, paths } from "../config.ts";
import type { AppLog } from "../log/app-log.ts";
import { sdkQuery } from "./claude-sdk.ts";
import type { ClaudeDeps } from "./claude.ts";
import type { GatewayOptions, LaneRunner } from "./gateway.ts";
import { type LocalClient, ollamaClient, reasoningOf } from "./ollama.ts";
import { startRecordingProxy } from "./proxy.ts";
import { newStepFolder } from "./step-folder.ts";
import { scaleFrom, tableFrom } from "./table.ts";

function claudeDeps(): ClaudeDeps {
	const user = process.env.USER;
	if (user === undefined) throw new Error("USER is not set, so Claude Code cannot find your plan's sign-in");
	return {
		query: sdkQuery,
		startProxy: (record) =>
			startRecordingProxy({
				upstreamHost: CONFIG.models.claude.upstreamHost,
				upstreamPort: CONFIG.models.claude.upstreamPort,
				secure: true,
				record,
			}),
		newFolder: () => newStepFolder(paths().claudeSteps, homedir()),
		releaseFolder: (path) => rmSync(path, { recursive: true, force: true }),
		user,
	};
}

/** The gateway's options from config.json, over the given database and app log. */
export function productionGateway(db: DatabaseSync, log: AppLog, inLane?: LaneRunner, release?: string): GatewayOptions {
	const scale = scaleFrom(CONFIG.models.claude);
	const local: LocalClient = ollamaClient({
		url: paths().ollamaUrl,
		maxTokens: CONFIG.models.local.maxTokens,
		contextWindow: CONFIG.models.local.contextWindow,
		think: reasoningOf(CONFIG.models.local.reasoningEffort),
	});
	return {
		db,
		table: tableFrom(CONFIG.models.table, scale),
		scale,
		monthlyCapUsd: CONFIG.models.claude.monthlyCapUsd,
		localModel: CONFIG.models.local.text,
		local,
		claude: claudeDeps(),
		log,
		now: () => new Date(),
		...(release === undefined ? {} : { release }),
		settings: { reasoning: CONFIG.models.local.reasoningEffort, maxTokens: CONFIG.models.local.maxTokens },
		...(inLane === undefined ? {} : { inLane }),
	};
}
