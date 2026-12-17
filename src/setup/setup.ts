/**
 * `npm run setup` (architecture, section 2): the steps that set up your Mac, and that can run again with the same result.
 * Each step checks what is there and changes only what differs, so a second run changes nothing. Every path comes from the
 * roots it is given, so the tests run the same steps on a temporary home folder. The service step writes its sandbox
 * profile and launchd entry, and prints the command that starts it; it never starts the service itself.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { CONFIG, paths } from "../config.ts";
import { installServiceFiles } from "../host/install.ts";
import { privateFolder } from "../store/files.ts";
import { buildSettings, configDir, guardPath, type Roots, writeConfig } from "./claude-code.ts";
import { offerClaudeDeny } from "./claude-deny.ts";

export interface SetupRoots extends Roots {
	/** ~/AI_Work/private-ai-live: the releases and the outbox. */
	live: string;
	/** Your login name, which the service's launchd entry carries for the sign-in. */
	user: string;
}

export interface SetupOptions {
	/** Add the one deny rule to ~/.claude, rather than only printing it. */
	applyClaudeDeny: boolean;
}

/** One setup step. It returns the lines to print, and changes only what is not already as the step wants it. */
export interface Step {
	name: string;
	run(roots: SetupRoots, options: SetupOptions): string[];
}

export const folderStep: Step = {
	name: "folders",
	run(roots) {
		const data = join(roots.privateDir, CONFIG.folders.data);
		const config = join(roots.privateDir, CONFIG.folders.config);
		privateFolder(roots.privateDir);
		privateFolder(data);
		privateFolder(config);
		privateFolder(join(data, CONFIG.folders.tmp));
		privateFolder(paths(process.env, roots.home).claudeSteps);
		const releases = join(roots.live, CONFIG.folders.releases);
		const outbox = join(roots.live, CONFIG.folders.outbox);
		for (const folder of [roots.live, releases, outbox]) mkdirSync(folder, { recursive: true });
		return [`folders: ${roots.privateDir} (0700, with data and config), ${roots.live} (with releases and outbox)`];
	},
};

export const claudeCodeStep: Step = {
	name: "claude-code",
	run(roots) {
		writeConfig(roots);
		const settings = buildSettings(roots) as { sandbox: { filesystem: Record<string, string[]> } };
		const filesystem = settings.sandbox.filesystem;
		return [
			`claude code: written to ${configDir(roots)}`,
			`  reads denied: ${filesystem.denyRead?.join(", ")}`,
			`  reads allowed back: ${filesystem.allowRead?.join(", ")}`,
			`  writes allowed: ${filesystem.allowWrite?.join(", ")}`,
			`  hook: ${guardPath(roots)}`,
			`  pai-code: ${join(configDir(roots), "bin", "pai-code")} (start it from ${roots.aiWork}/${CONFIG.folders.codingProject})`,
		];
	},
};

export const claudeDenyStep: Step = {
	name: "claude-deny",
	run(roots, options) {
		return offerClaudeDeny({ home: roots.home, privateDir: roots.privateDir, apply: options.applyClaudeDeny });
	},
};

export const serviceStep: Step = {
	name: "service",
	run(roots) {
		if (roots.user === "") throw new Error("USER is not set, so the service cannot be set up for your login");
		const logs = join(roots.privateDir, CONFIG.folders.data, CONFIG.folders.logs);
		privateFolder(logs);
		const lines = installServiceFiles({
			aiWork: roots.aiWork,
			outbox: join(roots.live, CONFIG.folders.outbox),
			live: roots.live,
			tmp: join(roots.privateDir, CONFIG.folders.tmp),
			claudeSteps: paths(process.env, roots.home).claudeSteps,
			logs,
			launchAgents: join(roots.home, "Library", "LaunchAgents"),
			node: roots.node,
			home: roots.home,
			user: roots.user,
		});
		const current = join(roots.live, CONFIG.folders.releases, CONFIG.folders.currentRelease);
		const next = existsSync(current)
			? "service: not started. To start it, run the launchctl line in the ticket's Mac steps (U)"
			: "service: not started, because no release is live yet. Run npm run deploy first";
		return [...lines, next];
	},
};

/** The steps, in order. */
export const STEPS: readonly Step[] = [folderStep, claudeCodeStep, claudeDenyStep, serviceStep];

/** Runs the steps in order and returns every line they print. */
export function runSetup(roots: SetupRoots, options: SetupOptions, steps: readonly Step[] = STEPS): string[] {
	return steps.flatMap((step) => step.run(roots, options));
}

