import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appendPublic, PublicRefused } from "../../src/privacy/public-writer.ts";
import { modeOf, scratchFolder } from "../helpers.ts";

describe("appendPublic", () => {
	let scratch: { path: string; remove: () => void };
	beforeEach(() => {
		scratch = scratchFolder("pai-append-");
	});
	afterEach(() => scratch.remove());

	it("appends one JSON line per public item to a day's log, with mode 0644", () => {
		const file = { name: "logs/2026-12-13.jsonl", items: [{ label: "public", value: { code: "a" } }] };
		const path = appendPublic({ outbox: scratch.path }, file);
		appendPublic({ outbox: scratch.path }, { name: file.name, items: [{ label: "public", value: { code: "b" } }] });
		expect(path).toBe(join(scratch.path, "logs", "2026-12-13.jsonl"));
		expect(readFileSync(path, "utf8")).toBe('{"code":"a"}\n{"code":"b"}\n');
		expect(statSync(path).mode & 0o777).toBe(0o644);
	});

	it("refuses a private item, names it by position, and writes nothing", () => {
		const reasons: string[] = [];
		expect(() =>
			appendPublic({ outbox: scratch.path, onRefuse: (reason) => reasons.push(reason) }, {
				name: "logs/2026-12-13.jsonl",
				items: [{ label: "public", value: "ok" }, { label: "private", value: "a private line" }],
			}),
		).toThrow(PublicRefused);
		expect(reasons).toEqual(["refused to append to logs/2026-12-13.jsonl: item 1 is labelled private, not public"]);
		expect(existsSync(join(scratch.path, "logs"))).toBe(false);
	});

	it("refuses a name other than logs/<day>.jsonl, and an empty file", () => {
		const reasons: string[] = [];
		const onRefuse = (reason: string) => reasons.push(reason);
		const item = [{ label: "public", value: 1 }];
		expect(() => appendPublic({ outbox: scratch.path, onRefuse }, { name: "status.json", items: item })).toThrow(PublicRefused);
		expect(() => appendPublic({ outbox: scratch.path, onRefuse }, { name: "logs/x.jsonl", items: item })).toThrow(PublicRefused);
		expect(() => appendPublic({ outbox: scratch.path, onRefuse }, { name: "logs/2026-12-13.jsonl", items: [] })).toThrow(PublicRefused);
		expect(reasons).toHaveLength(3);
	});

	it("does not touch a file that is not in the logs folder", () => {
		writeFileSync(join(scratch.path, "status.json"), "[]\n");
		expect(() => appendPublic({ outbox: scratch.path }, { name: "../status.json", items: [{ label: "public", value: 1 }] })).toThrow(PublicRefused);
		expect(readFileSync(join(scratch.path, "status.json"), "utf8")).toBe("[]\n");
	});

	it("refuses a log name with a folder in front of logs, or with text after .jsonl", () => {
		for (const name of ["old/logs/2026-12-17.jsonl", "logs/2026-12-17.jsonl.bak"]) {
			expect(() => appendPublic({ outbox: scratch.path }, { name, items: [{ label: "public", value: 1 }] })).toThrow(PublicRefused);
		}
		expect(existsSync(join(scratch.path, "old"))).toBe(false);
	});

	it("says why it refuses a wrong name or an empty append, and tells the refusal", () => {
		const reasons: string[] = [];
		const onRefuse = (reason: string) => reasons.push(reason);
		expect(() => appendPublic({ outbox: scratch.path, onRefuse }, { name: "logs/2026-12-17.jsonl", items: [] })).toThrow(PublicRefused);
		expect(() => appendPublic({ outbox: scratch.path, onRefuse }, { name: "status.json", items: [{ label: "public", value: 1 }] })).toThrow(
			PublicRefused,
		);
		expect(reasons).toEqual([
			"refused to append to logs/2026-12-17.jsonl: it has no items",
			"the outbox takes appended lines only as logs/<day>.jsonl",
		]);
	});

	it("puts each item on its own line, and sets mode 0644 on a file that already had another mode", () => {
		const folder = join(scratch.path, "logs");
		mkdirSync(folder);
		const file = join(folder, "2026-12-17.jsonl");
		writeFileSync(file, "", { mode: 0o600 });
		chmodSync(file, 0o600);
		appendPublic({ outbox: scratch.path }, {
			name: "logs/2026-12-17.jsonl",
			items: [{ label: "public", value: { a: 1 } }, { label: "public", value: 2 }],
		});
		expect(readFileSync(file, "utf8")).toBe('{"a":1}\n2\n');
		expect(modeOf(file)).toBe(0o644);
	});
});
