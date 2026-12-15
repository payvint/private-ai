/**
 * `npm run deploy` and `npm run rollback` (architecture, sections 2 and 3). They run in Claude Code's sandbox, which cannot
 * read ~/PrivateAI, so they write only inside the live copy: a release, and a line in the deploys log. Each step that
 * could break the service is checked first: the checks, then the release's own host, started with --check. The service
 * copies your task file itself when it adopts a release (service.ts), before the release's code can migrate it.
 */
import { appendFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { CONFIG } from "../config.ts";
import { assembleRelease, currentRelease, previousRelease, releaseNames, switchCurrent } from "./release.ts";

export interface DeployCommon {
	/** The live copy's folder, ~/AI_Work/private-ai-live. */
	live: string;
	now: Date;
	/** Runs the checks. Throws when they fail. */
	check(): void;
	/** Starts a release's host with --check. Throws when it cannot load. */
	gate(releaseFolder: string): void;
}

export interface DeployOptions extends DeployCommon {
	repo: string;
	version: string;
}

export interface DeployResult {
	release: string;
	previous?: string;
}

/** Adds one line to the deploys log, which the nightly report reads. It holds no personal data. */
function logDeploy(live: string, entry: Record<string, unknown>): void {
	appendFileSync(join(live, CONFIG.service.deploysFile), `${JSON.stringify(entry)}\n`);
}

/** Keeps the newest releases beyond the setting, and never the one `current` points at. */
export function pruneReleases(releasesDir: string, keep: number): string[] {
	if (!Number.isInteger(keep) || keep < 2) throw new Error("keep at least two releases, so a rollback has one to go back to");
	const current = currentRelease(releasesDir);
	const names = releaseNames(releasesDir);
	const removed = names.slice(0, Math.max(0, names.length - keep)).filter((name) => name !== current);
	for (const name of removed) rmSync(join(releasesDir, name), { recursive: true, force: true });
	return removed;
}

export function deploy(options: DeployOptions): DeployResult {
	options.check();
	const releasesDir = join(options.live, CONFIG.folders.releases);
	mkdirSync(releasesDir, { recursive: true });
	const name = assembleRelease({ repo: options.repo, releasesDir, version: options.version, now: options.now });
	const folder = join(releasesDir, name);
	try {
		options.gate(folder);
	} catch (error) {
		rmSync(folder, { recursive: true, force: true });
		throw error;
	}
	const previous = currentRelease(releasesDir);
	switchCurrent(releasesDir, name);
	logDeploy(options.live, { at: options.now.toISOString(), event: "deploy", release: name, previous: previous ?? null });
	pruneReleases(releasesDir, CONFIG.service.releasesKept);
	return previous === undefined ? { release: name } : { release: name, previous };
}

export interface RollbackResult {
	from: string;
	to: string;
}

/** Points `current` back at the release made just before it. The service restores nothing: see the ticket's notes. */
export function rollback(options: Pick<DeployCommon, "live" | "now" | "gate">): RollbackResult {
	const releasesDir = join(options.live, CONFIG.folders.releases);
	if (!existsSync(releasesDir)) throw new Error("there are no releases to roll back to");
	const from = currentRelease(releasesDir);
	if (from === undefined) throw new Error("nothing is live, so there is nothing to roll back from");
	const to = previousRelease(releaseNames(releasesDir), from);
	if (to === undefined) throw new Error("there is no earlier release to roll back to");
	options.gate(join(releasesDir, to));
	switchCurrent(releasesDir, to);
	logDeploy(options.live, { at: options.now.toISOString(), event: "rollback", release: to, previous: from });
	return { from, to };
}
