import { mkdtempSync, rmSync, statSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkStepsRoot, newStepFolder } from "../../src/models/step-folder.ts";
import { paths } from "../../src/config.ts";

let base = "";
let home = "";

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "private-ai-steps-test-"));
	home = join(base, "home");
});

afterEach(() => {
	rmSync(base, { recursive: true, force: true });
});

describe("the Claude steps root", () => {
	it("is outside the home folder, and each step gets its own empty folder in it", () => {
		const root = join(base, "steps");
		const folder = newStepFolder(root, home);
		expect(folder.startsWith(`${root}/step-`)).toBe(true);
		expect(readdirSync(folder)).toEqual([]);
		expect(statSync(root).mode & 0o777).toBe(0o700);
		expect(statSync(folder).mode & 0o777).toBe(0o700);
		expect(newStepFolder(root, home)).not.toBe(folder);
	});

	it("refuses a root inside the home folder, and creates nothing", () => {
		const root = join(home, "steps");
		expect(() => newStepFolder(root, home)).toThrow("outside your home folder");
		expect(() => checkStepsRoot(home, home)).toThrow("outside your home folder");
		expect(() => checkStepsRoot(join(home, "..", "other"), home)).not.toThrow();
	});

	it("refuses a relative root", () => {
		expect(() => checkStepsRoot("steps", home)).toThrow("absolute");
	});

	it("is /private/tmp/private-ai-steps by default, outside the home folder", () => {
		expect(paths({}, "/Users/you").claudeSteps).toBe("/private/tmp/private-ai-steps");
		expect(paths({ PRIVATE_AI_CLAUDE_STEPS: "/private/tmp/x" }, "/Users/you").claudeSteps).toBe("/private/tmp/x");
	});
});
