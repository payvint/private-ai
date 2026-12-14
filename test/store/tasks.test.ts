import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "../../src/store/database.ts";
import { createTask, saveStep, stepResult } from "../../src/store/tasks.ts";
import { count, scratchFolder } from "../helpers.ts";

const AT = "2026-12-13T09:00:00Z";
const STEP = { task: "t1", step: "1" };

function addWeight(db: DatabaseSync): void {
	db.prepare("INSERT INTO weights (measured_at, kg) VALUES (?, ?)").run(AT, 80);
}

describe("tasks and steps", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	let db: DatabaseSync;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-store-");
		db = openDatabase(join(scratch.path, "private-ai.db"));
		createTask(db, { id: "t1", plan: { steps: ["log"] }, at: AT });
	});
	afterEach(() => {
		db.close();
		scratch.remove();
	});

	it("saves a step's result and the records it writes together", () => {
		const saved = saveStep(db, STEP, { ok: true }, addWeight, AT);
		expect(saved).toBe(true);
		expect(stepResult(db, STEP)).toEqual({ result: { ok: true } });
		expect(count(db, "weights")).toBe(1);
	});

	it("saves nothing when the records fail, so a re-run can try again", () => {
		const failing = (db: DatabaseSync) => {
			addWeight(db);
			throw new Error("the write failed");
		};
		expect(() => saveStep(db, STEP, { ok: true }, failing, AT)).toThrow("the write failed");
		expect(count(db, "weights")).toBe(0);
		expect(stepResult(db, STEP)).toBeUndefined();
	});

	it("leaves a saved step alone, so its records are never written twice", () => {
		const write = vi.fn(addWeight);
		expect(saveStep(db, STEP, { ok: true }, write, AT)).toBe(true);
		expect(saveStep(db, STEP, { ok: false }, write, AT)).toBe(false);
		expect(write).toHaveBeenCalledTimes(1);
		expect(count(db, "weights")).toBe(1);
		expect(stepResult(db, STEP)).toEqual({ result: { ok: true } });
	});

	it("refuses a step of a task that doesn't exist, and saves nothing", () => {
		expect(() => saveStep(db, { task: "missing", step: "1" }, {}, addWeight, AT)).toThrow();
		expect(count(db, "weights")).toBe(0);
	});

	it("saves a missing result as null", () => {
		saveStep(db, { task: "t1", step: "2" }, undefined, () => {}, AT);
		expect(stepResult(db, { task: "t1", step: "2" })).toEqual({ result: null });
	});
});
