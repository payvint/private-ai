import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordCall, type CallRecord } from "../../src/log/call-log.ts";
import { openDatabase } from "../../src/store/database.ts";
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
