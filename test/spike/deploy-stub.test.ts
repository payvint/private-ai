import { existsSync, mkdtempSync, readFileSync, readlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deployStub } from "../../scripts/spike/deploy-stub.ts";

let live = "";

beforeEach(() => {
	live = mkdtempSync(join(tmpdir(), "pai-ticket03-live-"));
});

afterEach(() => {
	rmSync(live, { recursive: true, force: true });
});

describe("deployStub", () => {
	it("writes a release folder and points current at it", () => {
		const release = deployStub(live, "0.1.0", new Date("2026-12-12T10:20:30Z"));
		expect(release).toBe(join(live, "releases", "0.1.0-20261212102030"));
		expect(readFileSync(join(release, "RELEASE.txt"), "utf8")).toContain("builds nothing yet");
		expect(readlinkSync(join(live, "current"))).toBe(join("releases", "0.1.0-20261212102030"));
	});

	it("moves current to a later release and keeps the earlier one", () => {
		deployStub(live, "0.1.0", new Date("2026-12-12T10:20:30Z"));
		deployStub(live, "0.1.0", new Date("2026-12-12T11:00:00Z"));
		expect(readlinkSync(join(live, "current"))).toBe(join("releases", "0.1.0-20261212110000"));
		expect(existsSync(join(live, "releases", "0.1.0-20261212102030"))).toBe(true);
	});
});
