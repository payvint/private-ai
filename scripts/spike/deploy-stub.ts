/**
 * The stub of `npm run deploy`. Until the real deploy exists, it builds nothing. It lays out a release
 * folder in the live copy and points `current` at it, so the layout and the switch can be checked.
 */
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG } from "../../src/config.ts";

/** YYYYMMDDHHMMSS in UTC, so release names sort by time. */
function stamp(now: Date): string {
	return now.toISOString().replace(/\D/g, "").slice(0, 14);
}

/** Writes one release folder under `liveRoot/releases` and points `liveRoot/current` at it. Returns the release folder. */
export function deployStub(liveRoot: string, version: string, now: Date): string {
	const name = `${version}-${stamp(now)}`;
	const release = join(liveRoot, CONFIG.folders.releases, name);
	mkdirSync(release, { recursive: true });
	writeFileSync(join(release, "RELEASE.txt"), `stub release ${name}: builds nothing yet\n`);

	const link = join(liveRoot, `.current-${process.pid}`);
	rmSync(link, { force: true });
	symlinkSync(join(CONFIG.folders.releases, name), link);
	renameSync(link, join(liveRoot, "current"));
	return release;
}

function readVersion(packageJson: string): string {
	const pkg = JSON.parse(readFileSync(packageJson, "utf8")) as { version?: unknown };
	if (typeof pkg.version !== "string") throw new Error("package.json has no version");
	return pkg.version;
}

/** True when this file is the program Node was started with. Real paths are compared, since Node loads symlinks as their targets. */
function isEntry(): boolean {
	try {
		return realpathSync(process.argv[1] ?? "") === fileURLToPath(import.meta.url);
	} catch {
		return false;
	}
}

if (isEntry()) {
	const version = readVersion(fileURLToPath(new URL("../../package.json", import.meta.url)));
	const liveRoot = join(homedir(), CONFIG.folders.aiWork, CONFIG.folders.live);
	const release = deployStub(liveRoot, version, new Date());
	console.log(`Stub deploy: wrote ${release} and pointed ${join(liveRoot, "current")} at it.`);
}
