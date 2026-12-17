import { chmodSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PublicRefused, writePublic } from "../../src/privacy/public-writer.ts";
import { modeOf, scratchFolder } from "../helpers.ts";

describe("the public writer", () => {
	let scratch: { path: string; remove: () => void };
	beforeEach(() => {
		scratch = scratchFolder("pai-outbox-");
	});
	afterEach(() => scratch.remove());

	it("writes only the values of the public items", () => {
		const path = writePublic({ outbox: scratch.path }, {
			name: "status.json",
			items: [{ label: "public", value: { state: "ready" } }],
		});
		expect(path).toBe(join(scratch.path, "status.json"));
		expect(JSON.parse(readFileSync(path, "utf8"))).toEqual([{ state: "ready" }]);
	});

	it("refuses a private item, names it by position, and writes nothing", () => {
		const reasons: string[] = [];
		expect(() =>
			writePublic({ outbox: scratch.path, onRefuse: (reason) => reasons.push(reason) }, {
				name: "task.json",
				items: [{ label: "public", value: "ok" }, { label: "private", value: "a private line" }],
			}),
		).toThrow(PublicRefused);
		expect(reasons).toEqual(["refused to write task.json: item 1 is labelled private, not public"]);
		expect(reasons.join("")).not.toContain("a private line");
		expect(existsSync(join(scratch.path, "task.json"))).toBe(false);
	});

	it("refuses a bad file without a listener, too", () => {
		expect(() => writePublic({ outbox: scratch.path }, { name: "a.txt", items: [{ label: "public", value: 1 }] })).toThrow(PublicRefused);
	});

	it("refuses an empty file, because its content would be a guess, and says why", () => {
		const reasons: string[] = [];
		expect(() => writePublic({ outbox: scratch.path, onRefuse: (reason) => reasons.push(reason) }, { name: "a.json", items: [] })).toThrow(PublicRefused);
		expect(reasons).toEqual(["refused to write a.json: it has no items"]);
	});

	it("refuses a name that is not a plain .json file in the outbox, and says why", () => {
		const reasons: string[] = [];
		const names = ["../escape.json", "sub/a.json", ".hidden.json", "a.txt", "a.json.txt", "a.jsonx"];
		for (const name of names) {
			expect(() => writePublic({ outbox: scratch.path, onRefuse: (reason) => reasons.push(reason) }, { name, items: [{ label: "public", value: 1 }] })).toThrow(PublicRefused);
		}
		expect(reasons).toEqual(names.map(() => "the outbox takes only plain .json file names"));
	});

	it("sets the file to mode 0644, even over a private file of that name", () => {
		const path = join(scratch.path, "mode.json");
		writeFileSync(path, "old", { mode: 0o600 });
		expect(modeOf(path)).toBe(0o600);
		writePublic({ outbox: scratch.path }, { name: "mode.json", items: [{ label: "public", value: 1 }] });
		expect(modeOf(path)).toBe(0o644);
	});

	it("creates the outbox and writes a readable file in it", () => {
		const path = writePublic({ outbox: join(scratch.path, "nested") }, { name: "ok.json", items: [{ label: "public", value: 1 }] });
		expect(statSync(path).isFile()).toBe(true);
		expect(modeOf(path)).toBe(0o644);
	});

	it("sets mode 0644 on a file that was already there with another mode", () => {
		const path = join(scratch.path, "status.json");
		writeFileSync(path, "old", { mode: 0o600 });
		chmodSync(path, 0o600);
		writePublic({ outbox: scratch.path }, { name: "status.json", items: [{ label: "public", value: 1 }] });
		expect(modeOf(path)).toBe(0o644);
	});
});
