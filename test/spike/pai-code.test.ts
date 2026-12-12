import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Roots, configDir, guardPath, writeConfig } from "../../scripts/spike/claude-code-config.ts";

const HOOK_SOURCE = fileURLToPath(new URL("../../scripts/spike/guard-hook.ts", import.meta.url));

/** A stand-in for claude: it prints what pai-code passes it, and nothing else. */
const FAKE_CLAUDE = [
	"#!/bin/sh",
	'printf "CONFIG=%s\\n" "$CLAUDE_CONFIG_DIR"',
	'printf "KEY=%s\\n" "$ANTHROPIC_API_KEY"',
	'for arg in "$@"; do printf "ARG=%s\\n" "$arg"; done',
	"",
].join("\n");

let base = "";
let roots: Roots;
let project = "";
let bin = "";

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "pai-ticket03-code-"));
	roots = {
		home: base,
		aiWork: join(base, "AI_Work"),
		privateDir: join(base, "PrivateAI"),
		node: process.execPath,
		toolFolders: [],
		paiCode: { model: "test-model", effort: "test-effort" },
		hookSource: HOOK_SOURCE,
	};
	project = join(roots.aiWork, "private-ai");
	bin = join(base, "fake-bin");
	mkdirSync(project, { recursive: true });
	mkdirSync(bin, { recursive: true });
	writeConfig(roots);
	writeFileSync(join(bin, "claude"), FAKE_CLAUDE, { mode: 0o700 });
});

afterEach(() => {
	rmSync(base, { recursive: true, force: true });
});

const paiCodePath = () => join(configDir(roots), "bin", "pai-code");
const runPaiCode = (cwd: string, args: string[] = []) =>
	spawnSync(paiCodePath(), args, {
		cwd,
		encoding: "utf8",
		env: { PATH: `${bin}:/usr/bin:/bin`, HOME: base, ANTHROPIC_API_KEY: "test-key" },
	});

describe("pai-code", () => {
	it("starts claude with its own configuration, the model and effort from config, and no API key", () => {
		const result = runPaiCode(project, ["task"]);
		expect(result.status).toBe(0);
		const lines = result.stdout.split("\n");
		expect(lines).toContain(`CONFIG=${configDir(roots)}`);
		expect(lines).toContain("KEY=");
		expect(lines).toContain("ARG=--setting-sources");
		expect(lines).toContain("ARG=user");
		expect(lines).toContain("ARG=--model");
		expect(lines).toContain("ARG=test-model");
		expect(lines).toContain("ARG=--effort");
		expect(lines).toContain("ARG=test-effort");
		expect(lines).toContain("ARG=task");
	});

	it("ignores a test opt-out set in the shell, so the environment can't turn the hook off", () => {
		const result = spawnSync(paiCodePath(), ["task"], {
			cwd: project,
			encoding: "utf8",
			env: { PATH: `${bin}:/usr/bin:/bin`, HOME: base, PRIVATE_AI_HOOK_IMPORT: "1" },
		});
		expect(result.status).toBe(0);
		expect(result.stdout.split("\n")).toContain("ARG=task");
	});

	it("refuses to start outside ~/AI_Work", () => {
		const result = runPaiCode(base);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("start it inside");
		expect(result.stdout).not.toContain("CONFIG=");
	});

	it("refuses to start when the hook does not block a test read", () => {
		writeFileSync(guardPath(roots), "process.exit(0);\n");
		const result = runPaiCode(project);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("did not block");
		expect(result.stdout).not.toContain("CONFIG=");
	});
});
