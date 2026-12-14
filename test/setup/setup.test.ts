import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scratchFolder } from "../helpers.ts";
import { CONFIG } from "../../src/config.ts";
import { HOOK_SOURCE } from "../../src/setup/claude-code.ts";
import { type SetupRoots, runSetup } from "../../src/setup/setup.ts";

/** The files and folders under `root`, each with its mode and a hash of its content, so two runs can be compared. */
function snapshot(root: string): Record<string, string> {
	const out: Record<string, string> = {};
	const walk = (folder: string): void => {
		for (const name of readdirSync(folder).sort()) {
			const path = join(folder, name);
			const stat = statSync(path);
			const mode = (stat.mode & 0o777).toString(8);
			const key = relative(root, path);
			if (stat.isDirectory()) {
				out[key] = `dir ${mode}`;
				walk(path);
			} else {
				out[key] = `file ${mode} ${createHash("sha256").update(readFileSync(path)).digest("hex")}`;
			}
		}
	};
	walk(root);
	return out;
}

let home: { path: string; remove: () => void };
let roots: SetupRoots;

beforeEach(() => {
	home = scratchFolder("private-ai-setup-");
	roots = {
		home: home.path,
		aiWork: join(home.path, "AI_Work"),
		privateDir: join(home.path, "PrivateAI"),
		live: join(home.path, "AI_Work", CONFIG.folders.live),
		node: process.execPath,
		toolFolders: [join(home.path, ".npm")],
		paiCode: { model: "test-model", effort: "test-effort" },
		hookSource: HOOK_SOURCE,
		user: "test-user",
	};
});

afterEach(() => {
	home.remove();
});

describe("runSetup", () => {
	it("creates the private folder with its data and config folders, and the live copy's folders", () => {
		runSetup(roots, { applyClaudeDeny: false });
		expect(statSync(roots.privateDir).mode & 0o777).toBe(0o700);
		expect(statSync(join(roots.privateDir, CONFIG.folders.data)).mode & 0o777).toBe(0o700);
		expect(statSync(join(roots.privateDir, CONFIG.folders.config)).mode & 0o777).toBe(0o700);
		for (const folder of [CONFIG.folders.releases, CONFIG.folders.outbox]) {
			expect(existsSync(join(roots.live, folder))).toBe(true);
		}
	});

	it("writes Claude Code's configuration with private modes, and prints what it wrote", () => {
		const lines = runSetup(roots, { applyClaudeDeny: false });
		const config = join(roots.privateDir, CONFIG.folders.config, CONFIG.folders.claudeCode);
		expect(statSync(join(config, "settings.json")).mode & 0o777).toBe(0o600);
		expect(statSync(join(config, "bin", "pai-code")).mode & 0o777).toBe(0o700);
		expect(lines.join("\n")).toContain("reads denied:");
		expect(lines.join("\n")).toContain(join(config, "bin", "pai-code"));
	});

	it("keeps the login already in Claude Code's state file", () => {
		const config = join(roots.privateDir, CONFIG.folders.config, CONFIG.folders.claudeCode);
		mkdirSync(config, { recursive: true, mode: 0o700 });
		writeFileSync(join(config, ".claude.json"), JSON.stringify({ oauthAccount: { accountUuid: "synthetic" } }), { mode: 0o600 });
		runSetup(roots, { applyClaudeDeny: false });
		runSetup(roots, { applyClaudeDeny: false });
		const state = JSON.parse(readFileSync(join(config, ".claude.json"), "utf8")) as { oauthAccount: unknown };
		expect(state.oauthAccount).toEqual({ accountUuid: "synthetic" });
	});

	it("gives the same tree, the same modes and the same lines when it runs a second time", () => {
		const first = runSetup(roots, { applyClaudeDeny: false });
		const before = snapshot(home.path);
		const second = runSetup(roots, { applyClaudeDeny: false });
		expect(snapshot(home.path)).toEqual(before);
		expect(second).toEqual(first);
	});

	it("changes nothing in ~/.claude unless asked, and then adds the rule once", () => {
		const shown = runSetup(roots, { applyClaudeDeny: false });
		expect(existsSync(join(home.path, ".claude"))).toBe(false);
		expect(shown.join("\n")).toContain("--apply-claude-deny");

		runSetup(roots, { applyClaudeDeny: true });
		const once = snapshot(home.path);
		runSetup(roots, { applyClaudeDeny: true });
		expect(snapshot(home.path)).toEqual(once);
		const usual = JSON.parse(readFileSync(join(home.path, ".claude", "settings.json"), "utf8")) as {
			permissions: { deny: string[] };
		};
		expect(usual.permissions.deny).toEqual([`Read(//${roots.privateDir.replace(/^\//, "")}/**)`]);
	});
});
