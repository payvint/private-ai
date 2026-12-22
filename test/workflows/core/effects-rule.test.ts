/**
 * The rule of ticket 41: the ops and the workflows change nothing outside their own step except through the effects. This reads
 * the text of each file under src/workflows, and of the router's files in src/intake, and fails when one calls a writer directly.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../../src", import.meta.url));

/** The writers an op or a workflow must not call: a store write, a message, a reaction or a task start, by name. */
const DIRECT = /(^|[^.\w])(say|mark|startTask|storeWeight|recordWeight|supersedeWeight|supersedeRow)\(/;

/** The files that define the writers, and the effects module that calls them. Paths are relative to src/. */
const EXEMPT = new Set(["workflows/core/deps.ts", "workflows/weight/kg.ts", "workflows/core/effects.ts"]);

/** The folders of the ops and the workflows, and the router's files that live in src/intake next to other things. */
const FOLDERS = ["workflows"];
const ROUTER = ["intake/router/reading.ts", "intake/router/prompts.ts", "intake/router/part.ts", "intake/binding/bound.ts"];

/** Every .ts file under a folder of src, with its path relative to src/. */
function filesUnder(folder: string): string[] {
	return readdirSync(join(SRC, folder)).flatMap((name) => {
		const path = join(SRC, folder, name);
		if (statSync(path).isDirectory()) return filesUnder(relative(SRC, path));
		return name.endsWith(".ts") ? [relative(SRC, path)] : [];
	});
}

describe("the side-effect rule", () => {
	it("the pattern catches a direct call, and not a call through the effects", () => {
		expect(DIRECT.test("\tawait say(deps, task, message, text);")).toBe(true);
		expect(DIRECT.test("await storeWeight(deps, task, 70, \"kg\");")).toBe(true);
		expect(DIRECT.test("supersedeWeight(rowTask, undefined);")).toBe(true);
		expect(DIRECT.test("supersedeRow(db, change);")).toBe(true);
		expect(DIRECT.test("context.effects.supersedeRow(rowTask);")).toBe(false);
		expect(DIRECT.test("context.effects.supersedeWeight(rowTask, undefined);")).toBe(false);
		expect(DIRECT.test("await context.effects.reply(message, text);")).toBe(false);
		expect(DIRECT.test("await effects.startTask(kind, input);")).toBe(false);
		expect(DIRECT.test("const says = 1;")).toBe(false);
	});

	it("no op or workflow calls a writer directly, except the files that define them and the effects module", () => {
		const files = [...FOLDERS.flatMap(filesUnder), ...ROUTER];
		expect(files.length).toBeGreaterThan(10);
		const offenders = files
			.filter((file) => !EXEMPT.has(file))
			.filter((file) => DIRECT.test(readFileSync(join(SRC, file), "utf8")));
		expect(offenders).toEqual([]);
	});
});
