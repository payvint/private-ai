/**
 * `npm run logs` (ticket 45): prints the last entries of the service's public app log, one line each. It only reads the
 * outbox, so a coding session can run it. `--lines N` sets how many (default 50).
 */
import { join } from "node:path";
import { parseArgs } from "node:util";
import { CONFIG, paths } from "../src/config.ts";
import { formatEntry, recentEntries } from "../src/log/public-logs.ts";

const { values } = parseArgs({ options: { lines: { type: "string", default: "50" } } });
const count = Number(values.lines);
if (!Number.isInteger(count) || count < 1) {
	console.error("npm run logs: --lines takes a whole number of 1 or more");
	process.exitCode = 1;
} else {
	const entries = recentEntries(join(paths().outbox, CONFIG.folders.logs), count);
	if (entries.length === 0) console.log("no log entries yet: the service has not written a public log.");
	for (const entry of entries) console.log(formatEntry(entry));
}
