/**
 * `npm run setup` (architecture, section 2): the steps that set up your Mac, and that can run again with the same result.
 * Each step checks what is there and changes only what differs, so a second run changes nothing. Every path comes from the
 * roots it is given, so the tests run the same steps on a temporary home folder. Ticket 10 adds the service's sandbox and
 * launchd steps to the end of the list.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { CONFIG } from "../config.ts";
import { privateFolder } from "../store/files.ts";
import { buildSettings, configDir, guardPath, type Roots, writeConfig } from "./claude-code.ts";
import { offerClaudeDeny } from "./claude-deny.ts";

export interface SetupRoots extends Roots {
	/** ~/AI_Work/private-ai-live: the releases and the outbox. */
	live: string;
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

/** The steps, in order. */
export const STEPS: readonly Step[] = [folderStep, claudeCodeStep, claudeDenyStep];

/** Runs the steps in order and returns every line they print. */
export function runSetup(roots: SetupRoots, options: SetupOptions, steps: readonly Step[] = STEPS): string[] {
	return steps.flatMap((step) => step.run(roots, options));
}

