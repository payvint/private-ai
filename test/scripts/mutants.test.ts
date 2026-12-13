import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChecksConfig } from "../../scripts/checks/config.ts";
import { coreFiles, parseMutantsArgs, sourceFiles } from "../../scripts/mutants.ts";

const patterns = (include: string[], mutate: string[]): Pick<ChecksConfig, "include" | "mutate"> => ({ include, mutate });

describe("parseMutantsArgs", () => {
	it("takes no file, and shows 15 alive mutants by default", () => {
		expect(parseMutantsArgs([])).toEqual({ files: [], show: 15 });
	});

	it("reads the named files in order", () => {
		expect(parseMutantsArgs(["src/config.ts", "src/extension/index.ts"]).files).toEqual(["src/config.ts", "src/extension/index.ts"]);
	});

	it("reads --show", () => {
		expect(parseMutantsArgs(["--show", "3", "src/config.ts"])).toEqual({ files: ["src/config.ts"], show: 3 });
	});

	it("refuses an unknown option", () => {
		expect(() => parseMutantsArgs(["--all"])).toThrow(/unknown option --all/);
	});

	it("refuses a --show that is not a whole number", () => {
		expect(() => parseMutantsArgs(["--show", "many"])).toThrow(/whole number/);
	});
});

describe("coreFiles", () => {
	it("keeps the paths that both include and mutate match, sorted", () => {
		const paths = ["src/privacy/gate.ts", "src/config.ts", "src/extension/index.ts", "test/config.test.ts"];
		expect(coreFiles(paths, patterns(["src/**/*.ts"], ["src/config.ts", "src/privacy/**/*.ts"]))).toEqual([
			"src/config.ts",
			"src/privacy/gate.ts",
		]);
	});

	it("leaves out a mutate pattern that the include does not cover", () => {
		const paths = ["scripts/checks/run.ts", "src/config.ts"];
		expect(coreFiles(paths, patterns(["src/**/*.ts"], ["scripts/checks/run.ts", "src/config.ts"]))).toEqual(["src/config.ts"]);
	});
});

describe("sourceFiles", () => {
	let base = "";

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pai-ticket03-mutants-"));
	});

	afterEach(() => {
		rmSync(base, { recursive: true, force: true });
	});

	const write = (path: string) => {
		mkdirSync(dirname(join(base, path)), { recursive: true });
		writeFileSync(join(base, path), "export {};\n");
	};

	it("lists the .ts files under the root, and skips dot folders, node_modules, reports, coverage and dist", () => {
		for (const path of [
			"root.ts",
			"src/config.ts",
			"src/nested/deep.ts",
			"src/notes.md",
			".dev/copy.ts",
			"src/.cache/cached.ts",
			"node_modules/pkg/index.ts",
			"src/node_modules/inner.ts",
			"reports/checks/out.ts",
			"coverage/report.ts",
			"dist/build.ts",
		]) {
			write(path);
		}
		expect(sourceFiles(base).sort()).toEqual(["root.ts", "src/config.ts", "src/nested/deep.ts"]);
	});

	it("walks from the folder it is given, with paths relative to the root", () => {
		write("src/config.ts");
		write("src/nested/deep.ts");
		expect(sourceFiles(base, join(base, "src")).sort()).toEqual(["src/config.ts", "src/nested/deep.ts"]);
	});
});
