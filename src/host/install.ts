/**
 * The service's sandbox profile and launchd entry (architecture, sections 2 and 3). `npm run setup` writes them into
 * ~/Library/LaunchAgents. launchd starts the host from the live copy's `current` link, so a new release takes effect when
 * the host restarts on it. The entry gives the service USER and HOME, which the gateway needs.
 */
import { chmodSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG } from "../config.ts";
import { renderAgent } from "./launchd.ts";
import { renderProfile } from "./sandbox.ts";

export interface InstallRoots {
	aiWork: string;
	outbox: string;
	live: string;
	/** ~/PrivateAI/tmp: the service's temporary folder (TMPDIR). */
	tmp: string;
	/** The Claude steps root, which must already exist: its real path goes into the profile. */
	claudeSteps: string;
	/** ~/PrivateAI/data/logs, where launchd writes the host's output. */
	logs: string;
	/** ~/Library/LaunchAgents. */
	launchAgents: string;
	/** The Node program that runs the host, by absolute path. */
	node: string;
	home: string;
	user: string;
}

/** The command launchd runs: the sandbox, then Node, then the host inside the release `current` points at. */
export function serviceProgram(profilePath: string, live: string, node: string): string[] {
	const current = join(live, CONFIG.folders.releases, CONFIG.folders.currentRelease);
	return [
		CONFIG.system.sandboxExec,
		"-f",
		profilePath,
		node,
		"--experimental-strip-types",
		"--no-warnings=ExperimentalWarning",
		join(current, "src", "host", "host.ts"),
	];
}

/** The two files: the sandbox profile and the launchd entry. Their paths are real paths, since the profile compares them so. */
export function renderServiceFiles(roots: InstallRoots): { profile: string; plist: string; profilePath: string; plistPath: string } {
	const agents = realpathSync(roots.launchAgents);
	const label = CONFIG.launchd.serviceLabel;
	const profilePath = join(agents, "host.sb");
	const plistPath = join(agents, `${label}.plist`);
	const profile = renderProfile({
		aiWork: realpathSync(roots.aiWork),
		outbox: realpathSync(roots.outbox),
		claudeSteps: realpathSync(roots.claudeSteps),
		guarded: [profilePath, plistPath],
	});
	const current = join(roots.live, CONFIG.folders.releases, CONFIG.folders.currentRelease);
	const program = serviceProgram(profilePath, roots.live, roots.node);
	const plist = renderAgent({
		label,
		program,
		workingDirectory: current,
		logDirectory: roots.logs,
		environment: { HOME: roots.home, USER: roots.user, TMPDIR: roots.tmp },
	});
	return { profile, plist, profilePath, plistPath };
}

/** Writes both files, private, and returns the lines to print. Nothing is loaded here: that is setup's job. */
export function installServiceFiles(roots: InstallRoots): string[] {
	mkdirSync(roots.launchAgents, { recursive: true });
	const files = renderServiceFiles(roots);
	for (const [path, text] of [
		[files.profilePath, files.profile],
		[files.plistPath, files.plist],
	] as const) {
		writeFileSync(path, text, { mode: 0o600 });
		chmodSync(path, 0o600);
	}
	return [`service: sandbox profile ${files.profilePath}`, `service: launchd entry ${files.plistPath}`];
}
