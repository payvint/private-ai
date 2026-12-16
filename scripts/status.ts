/**
 * `npm run status` (architecture, section 2): shows what the service last wrote to the outbox. A missing, stale or
 * half-written file is reported as such; it never fails the command.
 */
import { join } from "node:path";
import { CONFIG, paths } from "../src/config.ts";
import { readStatus, releaseLine } from "../src/host/status.ts";

const read = readStatus(join(paths().outbox, CONFIG.service.statusFile), new Date());
if (read.state === "missing") {
	console.log("no status yet: the service has not written one. Is it set up and running?");
} else if (read.state === "unreadable") {
	console.log("the status file does not read yet. The service may be writing it now; try again.");
} else {
	const { status } = read;
	const age = read.ageSeconds;
	console.log(read.state === "stale" ? `stale: last written ${age}s ago` : `written ${age}s ago`);
	console.log(releaseLine(status));
	console.log(`version ${status.version}, mode ${status.mode}, up ${status.uptimeSeconds}s`);
	console.log(`lanes: local ${status.lanes.local.waiting} waiting, ${status.lanes.local.running} running; claude ${status.lanes.claude.waiting} waiting, ${status.lanes.claude.running} running`);
	console.log(status.errors.length === 0 ? "errors: none" : `errors: ${status.errors.map((e) => e.code).join(", ")}`);
}
