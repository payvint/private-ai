/**
 * `npm run canary` (ticket 02; architecture section 3): the spike again, to run before each Claude Code SDK update. It makes
 * one real request on your plan, so run it on the Mac. The exit code is 0 only when every check passes.
 */
import { pathToFileURL } from "node:url";
import { runSpike } from "./claude-query.ts";
import type { Finding } from "./redact.ts";

export async function canary(): Promise<number> {
	const run = await runSpike();
	const all: Finding[] = [...run.plan, ...run.log];
	const failed = all.filter((finding) => !finding.ok);
	for (const finding of failed) console.log(`FAIL ${finding.check}: ${finding.detail}`);
	console.log(failed.length === 0 ? `canary: all ${all.length} checks pass` : `canary: ${failed.length} of ${all.length} checks fail`);
	return failed.length === 0 ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	canary().then(
		(code) => {
			process.exitCode = code;
		},
		(error: unknown) => {
			console.error(error instanceof Error ? error.message : String(error));
			process.exitCode = 2;
		},
	);
}
