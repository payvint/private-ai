import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { deploy, type DeployCommon, pruneReleases, rollback } from "../../src/host/deploy.ts";
import { currentRelease, releaseNames, switchCurrent } from "../../src/host/release.ts";
import { scratchFolder } from "../helpers.ts";

let scratch: { path: string; remove: () => void };
let repo: string;
let live: string;
let releases: string;
const OLD = "20261213000000-0.1.0";
const NOW = new Date("2026-12-14T09:00:00Z");

beforeEach(() => {
	scratch = scratchFolder("private-ai-deploy-");
	repo = join(scratch.path, "repo");
	mkdirSync(join(repo, "src", "host"), { recursive: true });
	writeFileSync(join(repo, "src", "host", "host.ts"), "export {}\n");
	writeFileSync(join(repo, "config.json"), "{}\n");
	writeFileSync(join(repo, "package.json"), '{"version":"0.1.0"}\n');
	mkdirSync(join(repo, "node_modules"), { recursive: true });
	live = join(scratch.path, "live");
	releases = join(live, CONFIG.folders.releases);
	mkdirSync(join(releases, OLD), { recursive: true });
	switchCurrent(releases, OLD);
});

afterEach(() => {
	scratch.remove();
});

function common(gate: (folder: string) => void = () => {}, check: () => void = () => {}): DeployCommon {
	return { live, now: NOW, check, gate };
}

describe("deploy", () => {
	it("checks, builds, gates, points current at the new release, and logs the deploy", () => {
		const gated: string[] = [];
		let checked = false;
		const result = deploy({
			...common(
				(folder) => gated.push(folder),
				() => {
					checked = true;
				},
			),
			repo,
			version: "0.1.0",
		});
		expect(checked).toBe(true);
		expect(result).toEqual({ release: "20261214090000-0.1.0", previous: OLD });
		expect(gated).toEqual([join(releases, "20261214090000-0.1.0")]);
		expect(currentRelease(releases)).toBe("20261214090000-0.1.0");
		const line = JSON.parse(readFileSync(join(live, CONFIG.service.deploysFile), "utf8").trim());
		expect(line).toMatchObject({ event: "deploy", release: "20261214090000-0.1.0", previous: OLD });
	});

	it("builds nothing when the checks fail", () => {
		expect(() =>
			deploy({
				...common(
					() => {},
					() => {
						throw new Error("checks failed");
					},
				),
				repo,
				version: "0.1.0",
			}),
		).toThrow("checks failed");
		expect(releaseNames(releases)).toEqual([OLD]);
	});

	it("removes the new release and keeps the pointer when the gate fails", () => {
		expect(() =>
			deploy({
				...common(() => {
					throw new Error("the release does not load");
				}),
				repo,
				version: "0.1.0",
			}),
		).toThrow("the release does not load");
		expect(releaseNames(releases)).toEqual([OLD]);
		expect(currentRelease(releases)).toBe(OLD);
	});

	it("reports no previous release on the first deploy", () => {
		rmPointer();
		const result = deploy({ ...common(), repo, version: "0.1.0" });
		expect(result).toEqual({ release: "20261214090000-0.1.0" });
	});

	it("keeps only the newest releases beyond the setting, and never the one current points at", () => {
		for (const name of ["20261201000000-0.1.0", "20261202000000-0.1.0", "20261203000000-0.1.0", "20261204000000-0.1.0"]) {
			mkdirSync(join(releases, name));
		}
		const removed = pruneReleases(releases, 2);
		expect(removed.sort()).toEqual(["20261201000000-0.1.0", "20261202000000-0.1.0", "20261203000000-0.1.0"]);
		expect(releaseNames(releases)).toEqual(["20261204000000-0.1.0", OLD]);
	});

	it("refuses to keep fewer than two releases, so a rollback has one to go back to", () => {
		expect(() => pruneReleases(releases, 1)).toThrow(/at least two/);
	});
});

describe("rollback", () => {
	it("points current back at the release made just before it, after the gate passes", () => {
		const newer = "20261214000000-0.2.0";
		mkdirSync(join(releases, newer));
		switchCurrent(releases, newer);
		const gated: string[] = [];
		const result = rollback({ live, now: NOW, gate: (folder) => gated.push(folder) });
		expect(result).toEqual({ from: newer, to: OLD });
		expect(gated).toEqual([join(releases, OLD)]);
		expect(currentRelease(releases)).toBe(OLD);
		const lines = readFileSync(join(live, CONFIG.service.deploysFile), "utf8").trim().split("\n");
		expect(JSON.parse(lines[0] ?? "")).toMatchObject({ event: "rollback", release: OLD, previous: newer });
	});

	it("refuses when there are no releases, or nothing is live, or no earlier release", () => {
		expect(() => rollback({ live: join(scratch.path, "nothing"), now: NOW, gate: () => {} })).toThrow(/no releases/);
		rmPointer();
		expect(() => rollback({ live, now: NOW, gate: () => {} })).toThrow(/nothing is live/);
		switchCurrent(releases, OLD);
		expect(() => rollback({ live, now: NOW, gate: () => {} })).toThrow(/no earlier release/);
	});

	it("does not move the pointer when the gate fails", () => {
		mkdirSync(join(releases, "20261214000000-0.2.0"));
		switchCurrent(releases, "20261214000000-0.2.0");
		expect(() =>
			rollback({
				live,
				now: NOW,
				gate: () => {
					throw new Error("gate failed");
				},
			}),
		).toThrow("gate failed");
		expect(currentRelease(releases)).toBe("20261214000000-0.2.0");
		expect(existsSync(join(releases, OLD))).toBe(true);
	});
});

function rmPointer(): void {
	rmSync(join(releases, CONFIG.folders.currentRelease), { force: true });
}
