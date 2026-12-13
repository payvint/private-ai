/**
 * pi's configuration for one local model, in a folder only you can read (architecture, section 8): the ollama endpoint
 * in models.json, no login in auth.json, and the compaction point in settings.json. The endpoint must be on this Mac.
 */
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { privateFolder } from "../store/files.ts";
import { CONFIG } from "../config.ts";

export const LOCAL_PROVIDER = "ollama";

export interface LocalModel {
	/** The ollama endpoint, on this Mac only: 127.0.0.1 or localhost. */
	baseUrl: string;
	id: string;
	contextWindow: number;
	/** Tokens in the context at which a session compacts. */
	compactAt: number;
}

const ON_THIS_MAC = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/[^\s]*)?$/;

/** The three files pi reads from its agent folder, by name. Pure, so the settings can be checked without a file. */
export function localModelFiles(model: LocalModel): Record<string, string> {
	if (!ON_THIS_MAC.test(model.baseUrl)) throw new Error("the local model must answer from this Mac");
	if (!(model.compactAt > 0 && model.compactAt < model.contextWindow)) {
		throw new Error("compaction must start inside the context window");
	}
	const modelsJson = {
		providers: {
			[LOCAL_PROVIDER]: {
				baseUrl: model.baseUrl,
				api: "openai-completions",
				apiKey: "ollama",
				models: [{ id: model.id, contextWindow: model.contextWindow, maxTokens: CONFIG.models.local.maxTokens }],
			},
		},
	};
	const reserveTokens = model.contextWindow - model.compactAt;
	const settings = {
		compaction: {
			enabled: true,
			keepRecentTokens: CONFIG.models.local.keepRecentTokens,
			modelOverrides: { [`${LOCAL_PROVIDER}/${model.id}`]: { reserveTokens } },
		},
	};
	return {
		"models.json": `${JSON.stringify(modelsJson, null, "\t")}\n`,
		"auth.json": "{}\n",
		"settings.json": `${JSON.stringify(settings, null, "\t")}\n`,
	};
}

/** Writes the files into the agent folder, each with mode 0600. */
export function writeLocalModelFiles(agentDir: string, model: LocalModel): void {
	privateFolder(agentDir);
	for (const [name, text] of Object.entries(localModelFiles(model))) {
		const path = join(agentDir, name);
		writeFileSync(path, text, { mode: 0o600 });
		chmodSync(path, 0o600);
	}
}
