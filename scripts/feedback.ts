/**
 * `npm run feedback` (ticket 27, pulled forward): prints your feedback with the task it points to, the messages and replies of that
 * task, and the answers of its model calls. It opens the service's database and changes nothing. Run it in your own terminal: inside
 * Claude Code it refuses, since its output holds your private messages (src/feedback/report.ts).
 *   npm run feedback              the last 7 days (config: feedback.days)
 *   npm run feedback -- --days 3  the last 3 days
 *   npm run feedback -- --all     every entry
 */
import { configuredZone } from "../src/core/day.ts";
import { paths } from "../src/config.ts";
import { runFeedback } from "../src/feedback/report.ts";
import { openServiceDatabase } from "../src/store/database.ts";

const run = runFeedback(process.argv.slice(2), process.env, {
	now: new Date(),
	zone: configuredZone(),
	open: () => openServiceDatabase(paths().database),
});
for (const line of run.lines) console.log(line);
for (const line of run.errors) console.error(line);
process.exitCode = run.exitCode;
