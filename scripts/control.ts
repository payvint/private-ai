/**
 * `npm run pause` and `npm run resume` (architecture, section 2): a flag file in the live copy. The service reads the flag
 * within one poll and stops new intake; resume removes it. The flag holds nothing private.
 */
import { homedir } from "node:os";
import { liveFolder } from "../src/host/release.ts";
import { setPaused } from "../src/host/control.ts";

const action = process.argv[2];
if (action !== "pause" && action !== "resume") {
	console.error("usage: pause | resume");
	process.exit(2);
}
setPaused(liveFolder(homedir()), action === "pause");
console.log(action === "pause" ? "paused: the service stops new intake within a few seconds" : "resumed");
