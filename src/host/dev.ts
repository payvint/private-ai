/**
 * The dev copy (architecture, section 2): the repo run with synthetic data in .dev/. Its data sits under the repo, and the
 * entry refuses any path set outside it, so a mistake in a path can't reach ~/PrivateAI. Its local model calls wait in the
 * service's queue on localhost, behind the service's own calls (ticket 07), in the class config.json names for it.
 */
import { isAbsolute, join, relative } from "node:path";
import { CONFIG, LOOPBACK } from "../config.ts";
import type { Klass } from "../core/classes.ts";
import { CLASS_HEADER } from "../models/local-queue.ts";
import { type LocalClient, ollamaClient, reasoningOf } from "../models/ollama.ts";

export interface DevFolders {
	root: string;
	outbox: string;
}

/** True when `path` is the folder or lies inside it. */
function under(folder: string, path: string): boolean {
	const rel = relative(folder, path);
	return rel !== "" && !isAbsolute(rel) && rel.split(/[\\/]/)[0] !== "..";
}

function pick(env: Readonly<Record<string, string | undefined>>, name: string, fallback: string, repo: string): string {
	const value = env[name];
	if (value === undefined || value === "") return fallback;
	if (!under(repo, value)) throw new Error(`${name} must sit under the repo for the dev copy, so it can't reach your data`);
	return value;
}

/** The dev copy's data and outbox: the defaults under the repo's .dev folder, or the given values if they are under the repo too. */
export function devFolders(repo: string, env: Readonly<Record<string, string | undefined>>): DevFolders {
	const base = join(repo, CONFIG.dev.folder);
	return {
		root: pick(env, "PRIVATE_AI_ROOT", join(base, CONFIG.dev.privateFolder), repo),
		outbox: pick(env, "PRIVATE_AI_OUTBOX", join(base, CONFIG.dev.outboxFolder), repo),
	};
}

/** The queue's address on this Mac, from config.json. */
export function queueUrl(): string {
	return `http://${LOOPBACK}:${CONFIG.network.localQueuePort}`;
}

/** Ollama's API through the service's queue, with the dev copy's class. The queue reads the class from the header. */
export function queuedLocalClient(url: string, maxTokens: number, className: Klass): LocalClient {
	const withClass: typeof fetch = (input, init) =>
		fetch(input, {
			...init,
			headers: { ...(init?.headers as Record<string, string> | undefined), [CLASS_HEADER]: className },
		});
	return ollamaClient({
		url,
		maxTokens,
		contextWindow: CONFIG.models.local.contextWindow,
		think: reasoningOf(CONFIG.models.local.reasoningEffort),
		fetch: withClass,
	});
}

/** A local client that answers with a fixed reply, for a dev run that must not reach a model (config.json, dev.localModels). */
export function fakeLocalClient(reply: string): LocalClient {
	return async () => ({ text: reply, request: {}, response: {}, tokens: {}, truncated: false });
}

/** The dev copy's local client: the queue, or the fake reply. config.json chooses by default. */
export function devLocalClient(mode: string = CONFIG.dev.localModels): LocalClient {
	if (mode === "fake") return fakeLocalClient(CONFIG.dev.fakeReply);
	return queuedLocalClient(queueUrl(), CONFIG.models.local.maxTokens, CONFIG.dev.localClass as Klass);
}
