import { lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import {
	assembleRelease,
	currentRelease,
	linkTree,
	liveFolder,
	packageVersion,
	previousRelease,
	releaseName,
	releaseNames,
	switchCurrent,
} from "../../src/host/release.ts";
import { scratchFolder } from "../helpers.ts";

let scratch: { path: string; remove: () => void };

beforeEach(() => {
	scratch = scratchFolder("private-ai-release-");
});

afterEach(() => {
	scratch.remove();
});

function repoWithDependencies(): string {
	const repo = join(scratch.path, "repo");
	mkdirSync(join(repo, "src", "host"), { recursive: true });
	writeFileSync(join(repo, "src", "host", "host.ts"), "export {}\n");
	writeFileSync(join(repo, "config.json"), "{}\n");
	writeFileSync(join(repo, "package.json"), '{"version":"0.1.0"}\n');
	mkdirSync(join(repo, "node_modules", "pkg", "lib"), { recursive: true });
	writeFileSync(join(repo, "node_modules", "pkg", "lib", "index.js"), "module.exports = 1\n");
	return repo;
}

describe("release names", () => {
	it("starts with a UTC stamp, so the names sort by time", () => {
		expect(releaseName("0.1.0", new Date("2026-12-14T09:05:03Z"))).toBe("20261214090503-0.1.0");
	});

	it("refuses a version with a slash or a space", () => {
		expect(() => releaseName("1/2", new Date())).toThrow(/version/);
		expect(() => releaseName("1 2", new Date())).toThrow(/version/);
	});

	it("lists only the release-shaped folders, in time order", () => {
		const releases = join(scratch.path, "releases");
		for (const name of ["20261214090503-0.1.0", "20261213000000-0.1.0", "current", "notes", "20261215000000-0.2.0"]) {
			mkdirSync(join(releases, name), { recursive: true });
		}
		expect(releaseNames(releases)).toEqual(["20261213000000-0.1.0", "20261214090503-0.1.0", "20261215000000-0.2.0"]);
	});

	it("finds the release made just before the given one", () => {
		expect(previousRelease(["20260101000000-a", "20260102000000-b", "20260103000000-c"], "20260103000000-c")).toBe(
			"20260102000000-b",
		);
		expect(previousRelease(["20260101000000-a"], "20260101000000-a")).toBeUndefined();
		expect(previousRelease(["notes", "20260101000000-a"], "20260102000000-b")).toBe("20260101000000-a");
	});

	it("names the live copy under AI_Work", () => {
		expect(liveFolder("/Users/someone")).toBe(join("/Users/someone", CONFIG.folders.aiWork, CONFIG.folders.live));
	});

	it("reads the version from a package.json, or 0.0.0 when it has none", () => {
		expect(packageVersion(repoWithDependencies())).toBe("0.1.0");
		mkdirSync(join(scratch.path, "bare"));
		writeFileSync(join(scratch.path, "bare", "package.json"), "{}\n");
		expect(packageVersion(join(scratch.path, "bare"))).toBe("0.0.0");
	});
});

describe("the current pointer", () => {
	it("reads nothing while the pointer is missing", () => {
		expect(currentRelease(scratch.path)).toBeUndefined();
	});

	it("moves the pointer to a release, one release at a time", () => {
		const releases = join(scratch.path, "releases");
		mkdirSync(join(releases, "20261213000000-0.1.0"), { recursive: true });
		mkdirSync(join(releases, "20261214000000-0.2.0"));
		switchCurrent(releases, "20261213000000-0.1.0");
		expect(currentRelease(releases)).toBe("20261213000000-0.1.0");
		switchCurrent(releases, "20261214000000-0.2.0");
		expect(currentRelease(releases)).toBe("20261214000000-0.2.0");
		expect(readdirSync(releases).filter((name) => name.startsWith(".current"))).toEqual([]);
	});

	it("refuses to point at a release that is not there", () => {
		expect(() => switchCurrent(scratch.path, "20261213000000-0.1.0")).toThrow(/no release/);
	});
});

describe("building a release", () => {
	it("copies the program and config, links the dependencies, and writes a manifest", () => {
		const repo = repoWithDependencies();
		const releases = join(scratch.path, "live", "releases");
		mkdirSync(releases, { recursive: true });
		const name = assembleRelease({ repo, releasesDir: releases, version: "0.1.0", now: new Date("2026-12-14T09:00:00Z") });
		expect(name).toBe("20261214090000-0.1.0");
		const folder = join(releases, name);
		expect(readFileSync(join(folder, "src", "host", "host.ts"), "utf8")).toBe("export {}\n");
		expect(readFileSync(join(folder, "config.json"), "utf8")).toBe("{}\n");
		const linked = join(folder, "node_modules", "pkg", "lib", "index.js");
		expect(statSync(linked).ino).toBe(statSync(join(repo, "node_modules", "pkg", "lib", "index.js")).ino);
		expect(JSON.parse(readFileSync(join(folder, "MANIFEST.json"), "utf8"))).toMatchObject({ release: name, version: "0.1.0" });
	});

	it("refuses to build over a release that already exists", () => {
		const repo = repoWithDependencies();
		const releases = join(scratch.path, "releases");
		mkdirSync(releases);
		const now = new Date("2026-12-14T09:00:00Z");
		assembleRelease({ repo, releasesDir: releases, version: "0.1.0", now });
		expect(() => assembleRelease({ repo, releasesDir: releases, version: "0.1.0", now })).toThrow(/already exists/);
	});

	it("keeps symbolic links in the dependencies as links", () => {
		const source = join(scratch.path, "deps");
		const target = join(scratch.path, "copy");
		mkdirSync(join(source, "pkg"), { recursive: true });
		symlinkSync("pkg", join(source, "alias"));
		linkTree(source, target);
		expect(lstatSync(join(target, "alias")).isSymbolicLink()).toBe(true);
		expect(readlinkSync(join(target, "alias"))).toBe("pkg");
	});
});
