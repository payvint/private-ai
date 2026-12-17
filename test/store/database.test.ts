import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, openServiceDatabase } from "../../src/store/database.ts";
import { MIGRATIONS, userVersion } from "../../src/store/migrations.ts";
import { createTask } from "../../src/store/tasks.ts";
import { count, modeOf, scratchFolder } from "../helpers.ts";

describe("openDatabase", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-store-");
	});
	afterEach(() => scratch.remove());

	it("creates the schema from empty, with the file private in a private folder", () => {
		const path = join(scratch.path, "data", "private-ai.db");
		const db = openDatabase(path);
		expect(userVersion(db)).toBe(MIGRATIONS.length);
		const tables = db
			.prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
			.all()
			.map((row) => row.name);
		expect(tables).toEqual(expect.arrayContaining(["tasks", "steps", "memory_versions", "calls", "jobs"]));
		expect(modeOf(join(scratch.path, "data"))).toBe(0o700);
		expect(modeOf(path)).toBe(0o600);
		db.close();
	});

	it("gives the write-ahead files the database's own permissions", () => {
		const path = join(scratch.path, "private-ai.db");
		const db = openDatabase(path);
		createTask(db, { id: "t1", plan: null, at: "2026-12-13T09:00:00Z" });
		expect(modeOf(`${path}-wal`)).toBe(0o600);
		expect(modeOf(`${path}-shm`)).toBe(0o600);
		db.close();
	});

	it("restricts a folder that was already there with looser permissions", () => {
		const folder = join(scratch.path, "data");
		mkdirSync(folder);
		chmodSync(folder, 0o755);
		const db = openDatabase(join(folder, "private-ai.db"));
		expect(modeOf(folder)).toBe(0o700);
		db.close();
	});

	it("keeps the data and doesn't migrate again when it is opened twice", () => {
		const path = join(scratch.path, "private-ai.db");
		const first = openDatabase(path);
		createTask(first, { id: "t1", plan: null, at: "2026-12-13T09:00:00Z" });
		first.close();
		const second = openDatabase(path);
		expect(count(second, "tasks")).toBe(1);
		expect(userVersion(second)).toBe(MIGRATIONS.length);
		second.close();
	});

	it("runs only the entries it hasn't run yet", () => {
		const path = join(scratch.path, "private-ai.db");
		openDatabase(path, ["CREATE TABLE a (x INTEGER) STRICT;"]).close();
		const db = openDatabase(path, ["CREATE TABLE a (x INTEGER) STRICT;", "CREATE TABLE b (x INTEGER) STRICT;"]);
		expect(userVersion(db)).toBe(2);
		expect(count(db, "a")).toBe(0);
		expect(count(db, "b")).toBe(0);
		db.close();
	});

	it("refuses a database newer than the code, and changes nothing", () => {
		const path = join(scratch.path, "private-ai.db");
		const newer = ["CREATE TABLE a (x INTEGER) STRICT;", "CREATE TABLE b (x INTEGER) STRICT;"];
		openDatabase(path, newer).close();
		expect(() => openDatabase(path, ["CREATE TABLE a (x INTEGER) STRICT;"])).toThrow("newer than this code");
		const db = openDatabase(path, newer);
		expect(userVersion(db)).toBe(2);
		db.close();
	});

	it("rolls back a failing entry, so the next start can retry it", () => {
		const path = join(scratch.path, "private-ai.db");
		const first = "CREATE TABLE a (x INTEGER) STRICT;";
		const broken = "CREATE TABLE b (x INTEGER) STRICT; CREATE TABLE b (x INTEGER) STRICT;";
		expect(() => openDatabase(path, [first, broken])).toThrow();
		const db = openDatabase(path, [first, "CREATE TABLE b (x INTEGER) STRICT;"]);
		expect(userVersion(db)).toBe(2);
		expect(count(db, "b")).toBe(0);
		expect(existsSync(path)).toBe(true);
		db.close();
	});
});

describe("openServiceDatabase", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-store-");
	});
	afterEach(() => scratch.remove());

	it("opens a database at this code's version without changing it", () => {
		const path = join(scratch.path, "private-ai.db");
		openDatabase(path).close();
		const db = openServiceDatabase(path);
		expect(userVersion(db)).toBe(MIGRATIONS.length);
		db.close();
	});

	it("refuses a database at another version, and leaves it at that version", () => {
		const path = join(scratch.path, "private-ai.db");
		openDatabase(path, MIGRATIONS.slice(0, 2)).close();
		expect(() => openServiceDatabase(path)).toThrow("store.version_mismatch");
		const db = openDatabase(path, MIGRATIONS.slice(0, 2));
		expect(userVersion(db)).toBe(2);
		db.close();
	});

	it("refuses a database that does not exist, and creates nothing", () => {
		const path = join(scratch.path, "none.db");
		expect(() => openServiceDatabase(path)).toThrow("store.missing");
		expect(existsSync(path)).toBe(false);
	});
});
