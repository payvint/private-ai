import { mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { installServiceFiles, type InstallRoots, renderServiceFiles, serviceProgram } from "../../src/host/install.ts";
import { scratchFolder } from "../helpers.ts";

let scratch: { path: string; remove: () => void };
let roots: InstallRoots;

beforeEach(() => {
	scratch = scratchFolder("private-ai-install-");
	const aiWork = join(scratch.path, "AI_Work");
	const outbox = join(aiWork, CONFIG.folders.live, CONFIG.folders.outbox);
	mkdirSync(outbox, { recursive: true });
	roots = {
		aiWork,
		outbox,
		live: join(aiWork, CONFIG.folders.live),
		logs: join(scratch.path, "PrivateAI", "data", "logs"),
		launchAgents: join(scratch.path, "Library", "LaunchAgents"),
		node: process.execPath,
		home: scratch.path,
		user: "test-user",
		tmp: join(scratch.path, "PrivateAI", "tmp"),
		claudeSteps: join(scratch.path, "steps"),
	};
	mkdirSync(roots.logs, { recursive: true });
	mkdirSync(roots.launchAgents, { recursive: true });
	mkdirSync(roots.claudeSteps, { recursive: true });
});

afterEach(() => {
	scratch.remove();
});

describe("the service's sandbox profile and launchd entry", () => {
	it("runs the host from the live copy's current link, through the sandbox", () => {
		const program = serviceProgram("/profile.sb", "/live", "/node");
		expect(program).toEqual([
			CONFIG.system.sandboxExec,
			"-f",
			"/profile.sb",
			"/node",
			"--experimental-strip-types",
			"--no-warnings=ExperimentalWarning",
			join("/live", CONFIG.folders.releases, CONFIG.folders.currentRelease, "src", "host", "host.ts"),
		]);
	});

	it("sets the service's temporary folder as TMPDIR in the entry", () => {
		const files = renderServiceFiles(roots);
		expect(files.plist).toContain("<key>TMPDIR</key>");
		expect(files.plist).toContain(roots.tmp);
	});

	it("renders an entry with the label, the program, the logs, and your login and home", () => {
		const files = renderServiceFiles(roots);
		expect(files.plistPath.endsWith(`${CONFIG.launchd.serviceLabel}.plist`)).toBe(true);
		expect(files.plist).toContain(CONFIG.launchd.serviceLabel);
		expect(files.plist).toContain(files.profilePath);
		expect(files.plist).toContain("<key>USER</key>");
		expect(files.plist).toContain("test-user");
		expect(files.plist).toContain(roots.logs);
	});

	it("renders a profile that keeps the service out of AI_Work except the outbox, and guards its own files", () => {
		const files = renderServiceFiles(roots);
		expect(files.profile).toContain("(allow default)");
		expect(files.profile).toContain(realpathSync(roots.aiWork));
		expect(files.profile).toContain(realpathSync(roots.outbox));
		expect(files.profile).toContain(realpathSync(roots.claudeSteps));
		expect(files.profile).toContain(files.plistPath);
	});

	it("writes both files with private modes, and gives the same files when it runs again", () => {
		const lines = installServiceFiles(roots);
		expect(lines).toHaveLength(2);
		const files = renderServiceFiles(roots);
		expect(statSync(files.profilePath).mode & 0o777).toBe(0o600);
		expect(statSync(files.plistPath).mode & 0o777).toBe(0o600);
		const first = readFileSync(files.plistPath, "utf8");
		installServiceFiles(roots);
		expect(readFileSync(files.plistPath, "utf8")).toBe(first);
	});
});
