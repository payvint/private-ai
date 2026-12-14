/**
 * Writes the spike's sandbox profile and launchd entry, loads them, or removes them (ticket 04). Nothing is written
 * outside the folder you give, unless you give the LaunchAgents folder; `load` asks launchd to start the entry now.
 *
 *   render --dir <folder> [--ai-work <AI_Work>]   write host.sb and the plist into <folder>
 *   load   --dir <folder>                         bootstrap the plist in your login session
 *   unload --dir <folder>                         bootout it, and remove both files
 *
 * The labels and paths come from config.json, through src/config.ts, and PRIVATE_AI_ROOT and PRIVATE_AI_OUTBOX override the paths as usual.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CONFIG, paths } from "../../src/config.ts";
import { renderAgent } from "../../src/host/launchd.ts";
import { renderProfile } from "../../src/host/sandbox.ts";
import { privateFolder } from "../../src/store/files.ts";
import { writePrivate } from "./write-private.ts";

const LABEL = CONFIG.launchd.spikeLabel;
const repo = fileURLToPath(new URL("../../", import.meta.url));
const host = join(repo, "scripts/spike/host.ts");

function userId(): number {
	const id = process.getuid?.();
	if (id === undefined) throw new Error("launchd needs a macOS user id");
	return id;
}

function files(dir: string): { profile: string; plist: string } {
	return { profile: join(dir, "host.sb"), plist: join(dir, `${LABEL}.plist`) };
}

function render(dir: string, aiWork: string): void {
	const config = paths();
	privateFolder(dir);
	mkdirSync(config.outbox, { recursive: true });
	mkdirSync(config.logs, { recursive: true });
	const { profile, plist } = files(realpathSync(dir));
	const resolvedDir = realpathSync(dir);
	const guarded = [join(resolvedDir, "host.sb"), join(resolvedDir, `${LABEL}.plist`)];
	writePrivate(profile, renderProfile({ aiWork: realpathSync(aiWork), outbox: realpathSync(config.outbox), guarded }));
	writePrivate(
		plist,
		renderAgent({
			label: LABEL,
			program: [CONFIG.system.sandboxExec, "-f", guarded[0] ?? profile, process.execPath, "--experimental-strip-types", "--no-warnings=ExperimentalWarning", host],
			workingDirectory: repo,
			logDirectory: realpathSync(config.logs),
			environment: { PRIVATE_AI_ROOT: config.root, PRIVATE_AI_OUTBOX: config.outbox },
		}),
	);
	console.log(`render: wrote ${profile} and ${plist}`);
}

function load(dir: string): void {
	const { plist } = files(dir);
	execFileSync("launchctl", ["bootstrap", `gui/${userId()}`, plist], { stdio: "inherit" });
	console.log(`load: bootstrapped ${LABEL}`);
}

function unload(dir: string): void {
	execFileSync("launchctl", ["bootout", `gui/${userId()}/${LABEL}`], { stdio: "inherit" });
	for (const path of Object.values(files(dir))) if (existsSync(path)) rmSync(path);
	console.log(`unload: booted out ${LABEL} and removed its files`);
}

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: { dir: { type: "string" }, "ai-work": { type: "string" } },
});
const [command] = positionals;
const dir = values.dir;
if (dir === undefined) throw new Error("give --dir <folder>");
const aiWork = values["ai-work"] ?? join(homedir(), CONFIG.folders.aiWork);
if (command === "render") render(dir, aiWork);
else if (command === "load") load(dir);
else if (command === "unload") unload(dir);
else throw new Error("the commands are render, load and unload");
