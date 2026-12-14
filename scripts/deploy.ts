/**
 * `npm run deploy` (architecture, section 2). It runs the checks, builds a release in your live copy, gates it with the
 * release's own host, and points `current` at it. The service restarts on it. It writes only inside the live copy, so it
 * runs in Claude Code's sandbox, which cannot read your private folder.
 */
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG } from "../src/config.ts";
import { deploy } from "../src/host/deploy.ts";
import { liveFolder, packageVersion } from "../src/host/release.ts";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [checkCmd, ...checkArgs] = CONFIG.service.checkCommand;
if (checkCmd === undefined) throw new Error("config.json has no check command");

const result = deploy({
	repo,
	version: packageVersion(repo),
	live: liveFolder(homedir()),
	now: new Date(),
	check: () => {
		execFileSync(checkCmd, checkArgs, { cwd: repo, stdio: "inherit" });
	},
	gate: (folder) => {
		execFileSync(
			process.execPath,
			["--experimental-strip-types", "--no-warnings=ExperimentalWarning", join(folder, "src", "host", "host.ts"), "--check"],
			{ cwd: folder, stdio: ["ignore", "ignore", "inherit"] },
		);
	},
});
console.log(`deployed ${result.release}`);
if (result.previous !== undefined) console.log(`previous release: ${result.previous} (npm run rollback goes back to it)`);
