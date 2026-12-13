import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "../../src/store/database.ts";
import { countUse, getMemory, memoryVersions, putMemory, saveTaskSummary } from "../../src/store/memory.ts";
import { search } from "../../src/store/search.ts";
import { createTask } from "../../src/store/tasks.ts";
import { scratchFolder } from "../helpers.ts";

const T1 = "2026-12-12T09:00:00Z";
const T2 = "2026-12-13T09:00:00Z";

describe("memory", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	let db: DatabaseSync;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-store-");
		db = openDatabase(join(scratch.path, "private-ai.db"));
	});
	afterEach(() => {
		db.close();
		scratch.remove();
	});

	it("keeps every version of an item, and reads the latest", () => {
		const first = putMemory(db, { id: "lesson-1", kind: "lesson", body: "Eat before a run", label: "private", at: T1 });
		const second = putMemory(db, {
			id: "lesson-1",
			kind: "lesson",
			body: "Eat two hours before a run",
			label: "private",
			at: T2,
		});
		expect([first, second]).toEqual([1, 2]);
		expect(getMemory(db, "lesson-1")).toMatchObject({
			version: 2,
			body: "Eat two hours before a run",
			kind: "lesson",
			label: "private",
			createdAt: T2,
			uses: 0,
			helped: 0,
		});
		expect(memoryVersions(db, "lesson-1").map((v) => [v.version, v.body])).toEqual([
			[1, "Eat before a run"],
			[2, "Eat two hours before a run"],
		]);
	});

	it("refuses a change of kind for an existing item", () => {
		putMemory(db, { id: "f1", kind: "fact", body: "Lives alone", label: "private", at: T1 });
		expect(() => putMemory(db, { id: "f1", kind: "lesson", body: "Changed", label: "private", at: T2 })).toThrow(
			"different kind",
		);
		expect(memoryVersions(db, "f1")).toHaveLength(1);
	});

	it("counts uses and helpful uses, and refuses an unknown item", () => {
		putMemory(db, { id: "lesson-1", kind: "lesson", body: "Stretch", label: "private", at: T1 });
		countUse(db, "lesson-1", true);
		countUse(db, "lesson-1", false);
		expect(getMemory(db, "lesson-1")).toMatchObject({ uses: 2, helped: 1 });
		expect(() => countUse(db, "missing", true)).toThrow("no such item");
	});

	it("returns nothing for an unknown item", () => {
		expect(getMemory(db, "missing")).toBeUndefined();
		expect(memoryVersions(db, "missing")).toEqual([]);
	});

	it("searches a lesson's current version only", () => {
		putMemory(db, { id: "lesson-1", kind: "lesson", body: "Drink water", label: "public", at: T1 });
		putMemory(db, { id: "lesson-1", kind: "lesson", body: "Sleep early", label: "public", at: T2 });
		expect(search(db, "water", { labels: ["public"] })).toEqual([]);
		expect(search(db, "sleep", { labels: ["public"] })).toEqual([
			expect.objectContaining({ kind: "lesson", ref: "lesson-1", label: "public" }),
		]);
	});

	it("doesn't index facts", () => {
		putMemory(db, { id: "f1", kind: "fact", body: "Knee injury in May", label: "private", at: T1 });
		expect(search(db, "knee", { labels: ["private", "public"] })).toEqual([]);
	});

	it("saves a task's summary and indexes it, once per task", () => {
		createTask(db, { id: "t1", plan: null, at: T1 });
		saveTaskSummary(db, { task: "t1", body: "Logged a run of five kilometres", label: "public", at: T1 });
		expect(search(db, "kilometres", { labels: ["public"] })).toEqual([
			expect.objectContaining({ kind: "task", ref: "t1" }),
		]);
		expect(() => saveTaskSummary(db, { task: "t1", body: "Again", label: "public", at: T2 })).toThrow();
		expect(search(db, "again", { labels: ["public"] })).toEqual([]);
	});
});
