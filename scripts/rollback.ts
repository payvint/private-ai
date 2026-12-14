/**
 * `npm run rollback` (architecture, section 3): points `current` back at the release made before it, after the release
 * gate passes. It restores nothing: your task file is not changed back, so a migration that ran is not undone. See the
 * ticket's notes for the manual steps.
 */
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { rollback } from "../src/host/deploy.ts";
import { liveFolder } from "../src/host/release.ts";

const result = rollback({
	live: liveFolder(homedir()),
	now: new Date(),
	gate: (folder) => {
		execFileSync(
			process.execPath,
			["--experimental-strip-types", "--no-warnings=ExperimentalWarning", join(folder, "src", "host", "host.ts"), "--check"],
			{ cwd: folder, stdio: ["ignore", "ignore", "inherit"] },
		);
	},
});
console.log(`rolled back from ${result.from} to ${result.to}`);
