import { describe, expect, it } from "vitest";
import { CONFIG } from "../../../src/config.ts";
import type { Effects } from "../../../src/core/effects.ts";
import type { Checked } from "../../../src/workflows/weight/check.ts";
import { askTextOf, lineOf, optionsOf, type Saved, writeAll } from "../../../src/workflows/weight/writes.ts";
import type { Shown } from "../../../src/workflows/weight/reader.ts";
import type { WorkflowDeps } from "../../../src/workflows/core/deps.ts";
import { fill } from "../../../src/workflows/core/text.ts";

const NOW = new Date(Date.UTC(2026, 11, 15, 12));
const deps = { now: () => NOW, zone: "UTC" } as unknown as WorkflowDeps;
const input = { chatId: 1, messageId: 10, text: "", message: "", sentAt: NOW.toISOString(), rule: "read" as const };
const shown: Shown[] = [
	{ number: 1, rowTask: "row-1", kg: 70.2, at: NOW.toISOString() },
	{ number: 2, rowTask: "row-2", kg: 71, at: "2026-12-14T07:00:00.000Z" },
];

/** Effects that record each call, so a test can see what the write did. */
function recording() {
	const calls: unknown[][] = [];
	const effects = {
		storeWeight: (kg: number, unit: string, at: string) => {
			calls.push(["store", kg, unit, at]);
			return kg.toFixed(1);
		},
		supersedeWeight: (row: string, replacement: unknown) => calls.push(["supersede", row, replacement]),
	} as unknown as Effects;
	return { effects, calls };
}

describe("writeAll", () => {
	it("stores a log, changes a shown weight, and removes a shown weight; asks and nones write nothing", () => {
		const { effects, calls } = recording();
		const checked: Checked[] = [
			{ do: "log", kg: 80 },
			{ do: "change", record: 2, kg: 72 },
			{ do: "remove", record: 1 },
			{ do: "none", why: "model_none" },
			{ do: "ask", kind: "body", value: 80, kg: 80, why: "model_unsure" },
		];
		const saved = writeAll(deps, effects, input, checked, shown);
		expect(calls).toEqual([
			["store", 80, "kg", NOW.toISOString()],
			["supersede", "row-2", { kg: 72, at: "2026-12-14T07:00:00.000Z" }],
			["supersede", "row-1", undefined],
		]);
		expect(saved).toEqual([
			{ do: "log", kg: "80.0", day: "today" },
			{ do: "change", kg: "72.0", day: "yesterday" },
			{ do: "remove", kg: "70.2", day: "today" },
		]);
	});

	it("skips a change or removal of a record that was not shown", () => {
		const { effects, calls } = recording();
		expect(writeAll(deps, effects, input, [{ do: "change", record: 9, kg: 72 }, { do: "remove", record: 9 }], shown)).toEqual([]);
		expect(calls).toEqual([]);
	});
});

describe("writeAll on a past day", () => {
	it("stores a log at its own time, and says the day in words", () => {
		const { effects, calls } = recording();
		const saved = writeAll(deps, effects, input, [{ do: "log", kg: 74, at: "2026-12-13T08:00:00.000Z" }], shown);
		expect(calls).toEqual([["store", 74, "kg", "2026-12-13T08:00:00.000Z"]]);
		expect(saved).toEqual([{ do: "log", kg: "74.0", day: "on Sunday" }]);
		expect(lineOf(saved[0] as Saved)).toBe("Got it: 74.0 kg on Sunday");
	});

	it("a log of today is still said as today", () => {
		const { effects } = recording();
		const saved = writeAll(deps, effects, input, [{ do: "log", kg: 80 }], shown);
		expect(lineOf(saved[0] as Saved)).toBe("Got it: 80.0 kg today");
	});

	it("a change with a day gives its replacement row that day's time", () => {
		const { effects, calls } = recording();
		writeAll(deps, effects, input, [{ do: "change", record: 2, kg: 72, at: "2026-12-13T08:00:00.000Z" }], shown);
		expect(calls).toEqual([["supersede", "row-2", { kg: 72, at: "2026-12-13T08:00:00.000Z" }]]);
	});
});

describe("lineOf", () => {
	it("says a log, a change and a removal in their own lines", () => {
		expect(lineOf({ do: "log", kg: "80.0", day: "today" })).toBe(fill(CONFIG.weight.storedLine, { kg: "80.0", day: "today" }));
		expect(lineOf({ do: "change", kg: "72.0", day: "today" })).toBe(fill(CONFIG.weight.changedLine, { kg: "72.0", day: "today" }));
		expect(lineOf({ do: "remove", kg: "70.2", day: "today" })).toBe(fill(CONFIG.weight.removedLine, { kg: "70.2", day: "today" }));
	});
});

describe("optionsOf", () => {
	it("lists one, two or three kilograms as the person reads them", () => {
		expect(optionsOf([])).toBe("");
		expect(optionsOf([70])).toBe("70.0 kg");
		expect(optionsOf([70, 72])).toBe("70.0 kg or 72.0 kg");
		expect(optionsOf([70, 71, 72])).toBe("70.0 kg, 71.0 kg or 72.0 kg");
	});
});

describe("askTextOf", () => {
	it("gives the question of each kind, and nothing for a write, a none, or a change of a weight not shown", () => {
		expect(askTextOf({ do: "ask", kind: "body", value: 70, kg: 70, why: "model_unsure" }, shown, deps)).toBe("Is 70.0 kg your body weight?");
		expect(askTextOf({ do: "ask", kind: "unit", value: 72, why: "no_unit" }, shown, deps)).toBe("Is 72 in kg or lb?");
		expect(askTextOf({ do: "ask", kind: "which", kgs: [70, 72], why: "two_writes" }, shown, deps)).toBe("Which is your weight: 70.0 kg or 72.0 kg?");
		expect(askTextOf({ do: "ask", kind: "change", record: 1, kg: 72, why: "model_unsure" }, shown, deps)).toBe("Should I change 70.2 kg of today to 72.0 kg?");
		expect(askTextOf({ do: "ask", kind: "remove", record: 2, why: "model_unsure" }, shown, deps)).toBe("Should I remove 71.0 kg of yesterday?");
		expect(askTextOf({ do: "ask", kind: "remove", record: 9, why: "model_unsure" }, shown, deps)).toBeUndefined();
		expect(askTextOf({ do: "log", kg: 70 }, shown, deps)).toBeUndefined();
		expect(askTextOf({ do: "ask", kind: "day", kg: 74, words: "tomorrow", why: "bad_day" }, shown, deps)).toBe('I couldn\'t tell which day "tomorrow" is. Should I log 74.0 kg for today?');
	});
});
