import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordCall, type CallRecord } from "../../src/log/call-log.ts";
import { openDatabase } from "../../src/store/database.ts";
import { arr, bool, map, num, obj, oneOf, opt, str } from "@earendil-works/pi-schema";
import { WEIGHT_ACTIONS } from "../../src/workflows/weight/schema.ts";
import { checkAgainst, parseText } from "../../src/models/schema.ts";
import { monthStart, spentSince } from "../../src/models/spend.ts";
import { scratchFolder } from "../helpers.ts";

const schema = { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] } as const;

describe("structured output", () => {
	it("parses JSON text, and refuses text that is not JSON", () => {
		expect(parseText('{"answer":"ok"}')).toEqual({ ok: true, value: { answer: "ok" } });
		expect(parseText("not json")).toEqual({ ok: false, reason: "the output is not JSON" });
	});

	it("checks a value against its schema, and names the failing keyword, never the value", () => {
		expect(checkAgainst(schema, { answer: "ok" })).toEqual({ ok: true, value: { answer: "ok" } });
		const bad = checkAgainst(schema, { answer: { nested: 7 }, secret: "do not log" });
		expect(bad.ok).toBe(false);
		expect(JSON.stringify(bad)).not.toContain("do not log");
	});

	it("reads a numeric string as the number the schema asks for, and still refuses one that is not a number", () => {
		const numeric = { type: "object", properties: { value: { type: "number" } }, required: ["value"] } as const;
		expect(checkAgainst(numeric, { value: "80" })).toEqual({ ok: true, value: { value: 80 } });
		expect(checkAgainst(numeric, { value: "eighty" }).ok).toBe(false);
	});
});

const listed = obj({ actions: arr(obj({ action: oneOf(["log", "none"] as const), value: num(), quote: str(), sure: bool() })) });
const ITEM = { action: "log", value: 60, quote: "60 kg", sure: true };

describe("repairing the shapes the model writes instead of the schema's", () => {
	it("accepts a bare list, by wrapping it in the one array property", () => {
		expect(checkAgainst(listed, [ITEM])).toEqual({ ok: true, value: { actions: [ITEM] } });
	});

	it("accepts an item keyed by its action, by moving the key into the action", () => {
		expect(checkAgainst(listed, { actions: [{ log: { quote: "60 kg", sure: true, value: 60 } }] })).toEqual({ ok: true, value: { actions: [ITEM] } });
	});

	it("accepts the whole answer in a code fence, once it is parsed", () => {
		const parsed = parseText('```json\n{"actions":[{"action":"log","value":60,"quote":"60 kg","sure":true}]}\n```');
		expect(parsed).toEqual({ ok: true, value: { actions: [ITEM] } });
		expect(checkAgainst(listed, parsed.ok ? parsed.value : undefined)).toEqual({ ok: true, value: { actions: [ITEM] } });
	});

	it("accepts a bare fence with no language name too", () => {
		expect(parseText('```\n[{"action":"none","value":1,"quote":"x","sure":true}]\n```')).toEqual({ ok: true, value: [{ action: "none", value: 1, quote: "x", sure: true }] });
	});

	it("reads a fence only around the whole text, and allows whitespace after it", () => {
		expect(parseText('```json\n{"a":1}\n```\n').ok).toBe(true);
		expect(parseText('```json\n{"a":1}```').ok).toBe(true);
		expect(parseText('say ```json\n{"a":1}\n```').ok).toBe(false);
		expect(parseText('{"a":1}\n``` and more').ok).toBe(false);
		expect(parseText('```json\n{"a":1}\n``` and more').ok).toBe(false);
	});

	it("accepts a map and a list of maps, whose schemas give no properties", () => {
		expect(checkAgainst(map(str()), { a: "x" })).toEqual({ ok: true, value: { a: "x" } });
		expect(checkAgainst(obj({ rows: arr(map(str())) }), { rows: [{ log: "x" }] })).toEqual({ ok: true, value: { rows: [{ log: "x" }] } });
	});

	it("names the failing keyword in the reason when a value is refused", () => {
		expect(checkAgainst(listed, "nope")).toEqual({ ok: false, reason: "the output does not match the schema (type)" });
	});

	it("refuses a null value, and a list under a key the schema does not have, without failing on them", () => {
		expect(checkAgainst(listed, null).ok).toBe(false);
		expect(checkAgainst(listed, { actions: [], extra: [1] }).ok).toBe(false);
	});

	it("refuses an item that is null or a list, without failing on it", () => {
		expect(checkAgainst(listed, { actions: [null] }).ok).toBe(false);
		expect(checkAgainst(listed, { actions: [[ITEM]] }).ok).toBe(false);
	});

	it("wraps a bare list when the object has one list among other properties", () => {
		const withNote = obj({ note: opt(str()), actions: arr(obj({ action: oneOf(["log", "none"] as const), value: num(), quote: str(), sure: bool() })) });
		expect(checkAgainst(withNote, [ITEM])).toEqual({ ok: true, value: { actions: [ITEM] } });
	});

	it("reads an item key only through an enum that is all strings", () => {
		const mixed = obj({ items: arr(obj({ kind: { enum: ["log", 2] }, quote: str() })) });
		expect(checkAgainst(mixed, { items: [{ log: { quote: "x" } }] }).ok).toBe(false);
		const plain = obj({ items: arr(obj({ name: str(), quote: str() })) });
		expect(checkAgainst(plain, { items: [{ name: { quote: "x" } }] }).ok).toBe(false);
	});

	it("refuses a value the repairs do not fit", () => {
		expect(checkAgainst(listed, [{ foo: 1 }]).ok).toBe(false);
		expect(checkAgainst(listed, "nope").ok).toBe(false);
	});

	it("does not wrap a list when the object has two array properties", () => {
		const two = obj({ a: arr(str()), b: opt(arr(str())) });
		expect(checkAgainst(two, ["x"]).ok).toBe(false);
	});

	it("leaves an item with two keys alone", () => {
		const twoKeys = { log: { quote: "60 kg", sure: true, value: 60 }, none: { quote: "x", sure: true, value: 1 } };
		expect(checkAgainst(listed, { actions: [twoKeys] }).ok).toBe(false);
	});

	it("leaves an item whose key is not an enum value alone", () => {
		expect(checkAgainst(listed, { actions: [{ weigh: { quote: "60 kg", sure: true, value: 60 } }] }).ok).toBe(false);
	});

	it("repairs the reader's own schema, a bare list of keyed items", () => {
		const value = [{ log: { quote: "70 kg", sure: true, value: 70, unit: "kg" } }];
		expect(checkAgainst(WEIGHT_ACTIONS, value)).toEqual({ ok: true, value: { actions: [{ action: "log", quote: "70 kg", sure: true, value: 70, unit: "kg" }] } });
	});
});

describe("the monthly spend", () => {
	let scratch: { path: string; remove: () => void };
	beforeEach(() => {
		scratch = scratchFolder("pai-spend-");
	});
	afterEach(() => scratch.remove());

	const call = (side: "mac" | "claude", cost: number, startedAt: string): CallRecord => ({
		side,
		mode: side === "mac" ? "local" : "claude",
		provider: "test",
		model: "m",
		request: null,
		cost,
		startedAt,
		endedAt: startedAt,
		gatewayDecision: "allowed",
	});

	it("starts the month at its first instant in UTC", () => {
		expect(monthStart(new Date("2026-12-14T10:30:00Z"))).toBe("2026-12-01T00:00:00.000Z");
	});

	it("adds up the Claude calls of this month, and ignores local calls and earlier months", () => {
		const db = openDatabase(join(scratch.path, "log.db"));
		const start = monthStart(new Date("2026-12-14T10:00:00Z"));
		recordCall(db, call("claude", 0.5, "2026-12-02T00:00:00.000Z"));
		recordCall(db, call("claude", 0.25, "2026-12-14T09:00:00.000Z"));
		recordCall(db, call("mac", 0, "2026-12-03T00:00:00.000Z"));
		recordCall(db, call("claude", 9, "2026-11-30T23:00:00.000Z"));
		expect(spentSince(db, start)).toBeCloseTo(0.75);
		expect(spentSince(openDatabase(join(scratch.path, "empty.db")), start)).toBe(0);
		db.close();
	});
});
