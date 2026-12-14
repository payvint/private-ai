/**
 * The live copy's releases (architecture, section 2). A release is a folder with a copy of the program, named by its time
 * and version, so the names sort in the order they were made. `releases/current` points at the one the service runs.
 */
import { copyFileSync, cpSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG } from "../config.ts";

/** The live copy in your AI_Work folder: ~/AI_Work/private-ai-live, from the home folder. */
export function liveFolder(home: string): string {
	return join(home, CONFIG.folders.aiWork, CONFIG.folders.live);
}

/** The version in a folder's package.json, or 0.0.0 when it has none. */
export function packageVersion(folder: string): string {
	const pkg = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as { version?: unknown };
	return typeof pkg.version === "string" ? pkg.version : "0.0.0";
}

/** A release's name: a 14-digit UTC stamp, a dash, and the version. */
const NAME = /^\d{14}-[0-9A-Za-z.+-]+$/;

export function releaseName(version: string, now: Date): string {
	if (!/^[0-9A-Za-z.+-]+$/.test(version)) throw new Error("the version must hold only letters, digits, dots, plus and dashes");
	return `${now.toISOString().replace(/\D/g, "").slice(0, 14)}-${version}`;
}

/** The release folders in time order. Anything else in the folder is left alone. */
export function releaseNames(releasesDir: string): string[] {
	return readdirSync(releasesDir)
		.filter((name) => NAME.test(name))
		.sort();
}

/** The release made just before `current`, or undefined when there is none. */
export function previousRelease(names: readonly string[], current: string): string | undefined {
	return names
		.filter((name) => NAME.test(name) && name < current)
		.sort()
		.at(-1);
}

/** The name of the release `current` points at, or undefined while the link is missing. */
export function currentRelease(releasesDir: string): string | undefined {
	try {
		return readlinkSync(join(releasesDir, CONFIG.folders.currentRelease));
	} catch {
		return undefined;
	}
}

/** Points `current` at a release in one step: a new link is made beside it, then renamed over it. */
export function switchCurrent(releasesDir: string, name: string): void {
	if (!existsSync(join(releasesDir, name))) throw new Error(`there is no release ${name} to point at`);
	const link = join(releasesDir, `.current-${process.pid}`);
	rmSync(link, { force: true });
	symlinkSync(name, link);
	renameSync(link, join(releasesDir, CONFIG.folders.currentRelease));
}

/**
 * Copies a folder's tree, hard-linking its files, so a release costs no disk for what it shares with the repo's dependencies.
 * Links stay links. Only node_modules is linked this way: the program's own files are copied, so an edit in the repo never
 * reaches a release.
 */
export function linkTree(source: string, target: string): void {
	mkdirSync(target, { recursive: true });
	for (const entry of readdirSync(source, { withFileTypes: true })) {
		const from = join(source, entry.name);
		const to = join(target, entry.name);
		if (entry.isSymbolicLink()) symlinkSync(readlinkSync(from), to);
		else if (entry.isDirectory()) linkTree(from, to);
		else linkSync(from, to);
	}
}

export interface AssembleOptions {
	/** The repo folder the release is copied from. */
	repo: string;
	releasesDir: string;
	version: string;
	now: Date;
}

/** Builds one release folder from the repo: the program, its config and its dependencies. Returns the release's name. */
export function assembleRelease(options: AssembleOptions): string {
	const name = releaseName(options.version, options.now);
	const target = join(options.releasesDir, name);
	if (existsSync(target)) throw new Error(`release ${name} already exists`);
	mkdirSync(target, { recursive: true });
	cpSync(join(options.repo, "src"), join(target, "src"), { recursive: true });
	for (const file of ["config.json", "package.json"]) copyFileSync(join(options.repo, file), join(target, file));
	linkTree(join(options.repo, "node_modules"), join(target, "node_modules"));
	writeFileSync(
		join(target, "MANIFEST.json"),
		`${JSON.stringify({ release: name, version: options.version, builtAt: options.now.toISOString() }, null, 2)}\n`,
	);
	return name;
}
