import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { adoptedRelease, adoptRelease } from "../../src/host/adopt.ts";
import type { AppEvent, AppLog } from "../../src/log/app-log.ts";
import { openDatabase } from "../../src/store/database.ts";
import { scratchFolder } from "../helpers.ts";

let scratch: { path: string; remove: () => void };
let database: string;
let tasks: string;
let backups: string;
let adopted: string;
const events: AppEvent[] = [];
const log: AppLog = { write: (event) => events.push(event) };
const NOW = new Date("2026-12-14T09:00:00Z");

beforeEach(() => {
	scratch = scratchFolder("private-ai-adopt-");
	database = join(scratch.path, "private-ai.db");
	tasks = join(scratch.path, "tasks.db");
	backups = join(scratch.path, "backups");
	adopted = join(scratch.path, "adopted.json");
	events.length = 0;
});

afterEach(() => {
	scratch.remove();
});

function options(release: string) {
	return { database, tasks, backups, adopted, release, now: NOW, log };
}

describe("adopting a release", () => {
	it("records a new release without a backup when there is no database yet", () => {
		expect(adoptRelease(options("r1"))).toEqual({ adopted: true });
		expect(adoptedRelease(adopted)).toBe("r1");
		expect(statSync(adopted).mode & 0o777).toBe(0o600);
		expect(events).toEqual([{ level: "info", component: "deploy", code: "adopted" }]);
	});

	it("backs up the database first when a release is new to the data folder", () => {
		openDatabase(database).close();
		const result = adoptRelease(options("r1"));
		expect(result.adopted).toBe(true);
		expect(result.backup).toBeDefined();
		expect(existsSync(join(result.backup ?? "", "private-ai.db"))).toBe(true);
		expect(readdirSync(backups)).toHaveLength(1);
	});

	it("does nothing when the release was already adopted", () => {
		adoptRelease(options("r1"));
		events.length = 0;
		expect(adoptRelease(options("r1"))).toEqual({ adopted: false });
		expect(events).toEqual([]);
		expect(existsSync(backups)).toBe(false);
	});

	it("treats a record that does not read as not adopted, so the data is backed up again", () => {
		openDatabase(database).close();
		writeFileSync(adopted, "not json");
		expect(adoptedRelease(adopted)).toBeUndefined();
		expect(adoptRelease(options("r1")).backup).toBeDefined();
	});

	it("reads no record when the file is missing or has no release in it", () => {
		expect(adoptedRelease(join(scratch.path, "none.json"))).toBeUndefined();
		writeFileSync(adopted, '{"release": 3}');
		expect(adoptedRelease(adopted)).toBeUndefined();
	});
});
