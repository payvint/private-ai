import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	type Roots,
	buildSettings,
	claudeTempFolder,
	configDir,
	guardPath,
	readSetupConfig,
	writeConfig,
} from "../../src/setup/claude-code.ts";
import { CONFIG } from "../../src/config.ts";

const HOOK_SOURCE = fileURLToPath(new URL("../../src/setup/guard-hook.ts", import.meta.url));

interface Settings {
	sandbox: {
		allowUnsandboxedCommands: boolean;
		filesystem: { denyRead: string[]; allowRead: string[]; allowWrite: string[] };
	};
	permissions: { allow: string[]; deny: string[] };
	hooks: { PreToolUse: { matcher: string; hooks: { command: string; onFailure: string }[] }[] };
}

let base = "";
let roots: Roots;

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "private-ai-config-"));
	roots = {
		home: base,
		aiWork: join(base, "AI_Work"),
		privateDir: join(base, "PrivateAI"),
		node: process.execPath,
		toolFolders: [join(base, ".npm")],
		paiCode: { model: "test-model", effort: "test-effort" },
		hookSource: HOOK_SOURCE,
	};
});

afterEach(() => {
	rmSync(base, { recursive: true, force: true });
});

const mode = (path: string) => statSync(path).mode & 0o777;
const settingsOnDisk = (): Settings => {
	writeConfig(roots);
	return JSON.parse(readFileSync(join(configDir(roots), "settings.json"), "utf8")) as Settings;
};

describe("the settings", () => {
	it("denies reads of the home folder and allows back ~/AI_Work and the tool folders only", () => {
		const settings = settingsOnDisk();
		expect(settings.sandbox.filesystem.denyRead).toEqual([base, "/private/tmp", "/private/var/folders"]);
		expect(settings.sandbox.filesystem.allowRead).toEqual([roots.aiWork, join(base, ".npm"), claudeTempFolder(process.getuid?.())]);
		expect(settings.sandbox.filesystem.allowWrite).toEqual([roots.aiWork]);
		expect(settings.sandbox.allowUnsandboxedCommands).toBe(false);
	});

	it("allows commands to reach localhost, with no proxy", () => {
		const settings = settingsOnDisk() as unknown as { sandbox: { network: Record<string, unknown> } };
		expect(settings.sandbox.network).toEqual({ allowLocalBinding: true });
	});

	it("names Claude Code's temporary folder for the user, and needs a user id", () => {
		expect(claudeTempFolder(501)).toBe("/private/tmp/claude-501");
		expect(() => claudeTempFolder(undefined)).toThrow("no user id");
	});

	it("denies your data, and the Garmin server, in its permissions", () => {
		const { deny } = settingsOnDisk().permissions;
		expect(deny).toContain(`Read(//${roots.privateDir.slice(1)}/**)`);
		expect(deny).toContain(`Edit(//${roots.privateDir.slice(1)}/**)`);
		expect(deny).toContain("mcp__garmin-coach");
	});

	it("runs the hook on every file tool, and blocks the call if the hook fails", () => {
		const [group] = settingsOnDisk().hooks.PreToolUse;
		expect(group?.matcher).toContain("NotebookEdit");
		expect(group?.matcher).toContain("WebFetch");
		expect(group?.hooks[0]?.command).toContain(` ${CONFIG.network.privatePorts[0]}`);
		expect(group?.hooks[0]?.command).toContain(guardPath(roots));
		expect(group?.hooks[0]?.command).toContain(roots.aiWork);
		expect(group?.hooks[0]?.onFailure).toBe("block");
	});

	it("refuses a path with a space or a quote, because it goes into a shell command", () => {
		expect(() => buildSettings({ ...roots, privateDir: join(base, "Private Data") })).toThrow();
	});
});

describe("writeConfig", () => {
	it("writes the configuration with private modes", () => {
		writeConfig(roots);
		expect(mode(configDir(roots))).toBe(0o700);
		expect(mode(join(configDir(roots), "settings.json"))).toBe(0o600);
		expect(mode(join(configDir(roots), "bin", "pai-code"))).toBe(0o700);
		expect(mode(guardPath(roots))).toBe(0o600);
		expect(mode(roots.privateDir)).toBe(0o700);
		expect(mode(join(roots.privateDir, "data"))).toBe(0o700);
	});

	it("copies the hook as it is", () => {
		writeConfig(roots);
		expect(readFileSync(guardPath(roots), "utf8")).toBe(readFileSync(HOOK_SOURCE, "utf8"));
	});

	it("writes pai-code's model and effort from config, and never touches ~/.claude", () => {
		writeConfig(roots);
		expect(JSON.parse(readFileSync(join(configDir(roots), "pai-code.json"), "utf8"))).toEqual({
			model: "test-model",
			effort: "test-effort",
		});
		expect(existsSync(join(base, ".claude"))).toBe(false);
	});
});

describe("Claude Code's state file", () => {
	const statePath = () => join(configDir(roots), ".claude.json");
	const folder = () => join(roots.aiWork, "private-ai");
	const writeState = (text: string) => {
		mkdirSync(configDir(roots), { recursive: true });
		writeFileSync(statePath(), text);
	};
	const stateOnDisk = () => JSON.parse(readFileSync(statePath(), "utf8")) as Record<string, unknown>;

	it("gets the first-run flags, with mode 0600, when there is no file", () => {
		writeConfig(roots);
		expect(stateOnDisk()).toEqual({
			hasCompletedOnboarding: true,
			projects: { [folder()]: { hasTrustDialogAccepted: true } },
		});
		expect(mode(statePath())).toBe(0o600);
	});

	it("keeps the login and the other projects, and makes the file private again", () => {
		writeState(
			JSON.stringify({
				userID: "synthetic-user",
				oauthAccount: { accountUuid: "synthetic-account" },
				projects: { "/synthetic/other": { allowedTools: ["Read"] } },
			}),
		);
		chmodSync(statePath(), 0o644);
		writeConfig(roots);
		expect(stateOnDisk()).toEqual({
			userID: "synthetic-user",
			oauthAccount: { accountUuid: "synthetic-account" },
			hasCompletedOnboarding: true,
			projects: {
				"/synthetic/other": { allowedTools: ["Read"] },
				[folder()]: { hasTrustDialogAccepted: true },
			},
		});
		expect(mode(statePath())).toBe(0o600);
	});

	it("keeps the other fields of an entry for the trusted folder", () => {
		writeState(JSON.stringify({ projects: { [folder()]: { allowedTools: ["Bash"], hasTrustDialogAccepted: false } } }));
		writeConfig(roots);
		expect(stateOnDisk().projects).toEqual({ [folder()]: { allowedTools: ["Bash"], hasTrustDialogAccepted: true } });
	});

	it("replaces a projects value that is not an object", () => {
		writeState(JSON.stringify({ userID: "synthetic-user", projects: "not an object" }));
		writeConfig(roots);
		expect(stateOnDisk()).toEqual({
			userID: "synthetic-user",
			hasCompletedOnboarding: true,
			projects: { [folder()]: { hasTrustDialogAccepted: true } },
		});
	});

	it("refuses invalid JSON, changes nothing, and writes no settings", () => {
		writeState("{ not json");
		expect(() => writeConfig(roots)).toThrow(/not valid JSON/);
		expect(readFileSync(statePath(), "utf8")).toBe("{ not json");
		expect(existsSync(join(configDir(roots), "settings.json"))).toBe(false);
	});

	it("refuses a JSON list, changes nothing, and writes no settings", () => {
		writeState("[]");
		expect(() => writeConfig(roots)).toThrow(/JSON object/);
		expect(readFileSync(statePath(), "utf8")).toBe("[]");
		expect(existsSync(join(configDir(roots), "settings.json"))).toBe(false);
	});
});

describe("readSetupConfig", () => {
	const claudeCode = (section: unknown) => ({ claudeCode: section });

	it("reads pai-code's settings and the tool folders", () => {
		const config = claudeCode({ paiCode: { model: "m", effort: "e" }, toolFolders: [".npm"] });
		expect(readSetupConfig(config)).toEqual({ paiCode: { model: "m", effort: "e" }, toolFolders: [".npm"] });
	});

	it("reads the repo's own config.json without throwing, with a model and an effort", () => {
		const settings = readSetupConfig(CONFIG);
		expect(settings.paiCode.model.length).toBeGreaterThan(0);
		expect(settings.paiCode.effort.length).toBeGreaterThan(0);
		expect(Array.isArray(settings.toolFolders)).toBe(true);
	});

	it("refuses a config without an effort", () => {
		expect(() => readSetupConfig(claudeCode({ paiCode: { model: "m" }, toolFolders: [] }))).toThrow();
	});

	it("refuses a tool folder that goes up with ..", () => {
		expect(() => readSetupConfig(claudeCode({ paiCode: { model: "m", effort: "e" }, toolFolders: ["../x"] }))).toThrow();
	});
});
