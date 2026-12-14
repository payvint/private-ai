import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { backup } from "../../src/store/backup.ts";
import { openDatabase } from "../../src/store/database.ts";
import { createTask } from "../../src/store/tasks.ts";
import { count, modeOf, scratchFolder } from "../helpers.ts";

const HOUR = 3_600_000;
const START = Date.parse("2026-12-13T02:00:00.000Z");

describe("backup", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	let database: string;
	let tasks: string;
	let backups: string;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-store-");
		const data = join(scratch.path, "data");
		database = join(data, "private-ai.db");
		tasks = join(data, "tasks.db");
		backups = join(data, "backups");
		const db = openDatabase(database);
		createTask(db, { id: "t1", plan: null, at: "2026-12-13T01:00:00Z" });
		db.close();
		const pi = new DatabaseSync(tasks);
		pi.exec("CREATE TABLE runs (id INTEGER PRIMARY KEY) STRICT; INSERT INTO runs (id) VALUES (1);");
		pi.close();
	});
	afterEach(() => scratch.remove());

	function run(hours: number, keep?: number) {
		return backup({ database, tasks, backups, now: new Date(START + hours * HOUR), keep });
	}

	it("copies both files into a folder named by the time, each private", () => {
		const result = run(0);
		expect(result.folder).toBe(join(backups, "2026-12-13T02-00-00-000Z"));
		expect(result.files).toEqual(["private-ai.db", "tasks.db"]);
		expect(modeOf(result.folder)).toBe(0o700);
		expect(modeOf(join(result.folder, "private-ai.db"))).toBe(0o600);
		expect(modeOf(join(result.folder, "tasks.db"))).toBe(0o600);
		const copy = new DatabaseSync(join(result.folder, "private-ai.db"), { readOnly: true });
		expect(count(copy, "tasks")).toBe(1);
		copy.close();
	});

	it("copies only the database when there is no task file yet", () => {
		const data = join(scratch.path, "data");
		const result = backup({ database, tasks: join(data, "missing.db"), backups, now: new Date(START) });
		expect(result.files).toEqual(["private-ai.db"]);
		expect(existsSync(join(result.folder, "missing.db"))).toBe(false);
	});

	it("keeps the last 7 runs, and removes the older ones", () => {
		for (let hour = 0; hour < 7; hour++) run(hour);
		expect(readdirSync(backups)).toHaveLength(7);
		const eighth = run(7);
		expect(eighth.removed).toEqual(["2026-12-13T02-00-00-000Z"]);
		const kept = readdirSync(backups).sort();
		expect(kept).toHaveLength(7);
		expect(kept[0]).toBe("2026-12-13T03-00-00-000Z");
		expect(kept[6]).toBe("2026-12-13T09-00-00-000Z");
	});

	it("removes a run that fails part way, so it doesn't count", () => {
		run(0);
		writeFileSync(tasks, "not a database");
		expect(() => run(1)).toThrow();
		expect(readdirSync(backups)).toEqual(["2026-12-13T02-00-00-000Z"]);
	});

	it("refuses when there is no database, and creates nothing", () => {
		expect(() => backup({ database: join(scratch.path, "none.db"), tasks, backups, now: new Date(START) })).toThrow(
			"no database to back up",
		);
		expect(existsSync(backups)).toBe(false);
	});

	it("refuses to keep fewer than one run, before copying anything", () => {
		expect(() => run(0, 0)).toThrow("at least one backup run");
		expect(existsSync(backups)).toBe(false);
	});
});
