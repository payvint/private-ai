import { createHash } from "node:crypto";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "../../src/store/database.ts";
import { saveToolOutput } from "../../src/store/tool-outputs.ts";
import { createTask } from "../../src/store/tasks.ts";
import { count, scratchFolder } from "../helpers.ts";

const AT = "2026-12-13T09:00:00Z";

describe("saveToolOutput", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	let db: DatabaseSync;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-store-");
		db = openDatabase(join(scratch.path, "private-ai.db"));
		createTask(db, { id: "t1", plan: null, at: AT });
	});
	afterEach(() => {
		db.close();
		scratch.remove();
	});

	it("saves the output with its SHA-256 digest and its label", () => {
		const body = "{\"steps\":3}";
		const saved = saveToolOutput(db, { task: "t1", step: "2", label: "private", body, at: AT });
		expect(saved.digest).toBe(createHash("sha256").update(body).digest("hex"));
		expect(saved.id).toBe(1);
		const row = db.prepare("SELECT label, digest, body FROM tool_outputs WHERE id = ?").get(saved.id);
		expect(row).toEqual({ label: "private", digest: saved.digest, body });
	});

	it("gives the same text the same digest", () => {
		const first = saveToolOutput(db, { task: "t1", step: "1", label: "public", body: "same", at: AT });
		const second = saveToolOutput(db, { task: "t1", step: "2", label: "public", body: "same", at: AT });
		expect(second.digest).toBe(first.digest);
		expect(count(db, "tool_outputs")).toBe(2);
	});

	it("refuses a label it doesn't know", () => {
		expect(() =>
			saveToolOutput(db, { task: "t1", step: "1", label: "secret" as unknown as "private", body: "x", at: AT }),
		).toThrow();
		expect(count(db, "tool_outputs")).toBe(0);
	});
});
