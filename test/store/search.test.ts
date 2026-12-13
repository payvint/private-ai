import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "../../src/store/database.ts";
import { putMemory } from "../../src/store/memory.ts";
import { search } from "../../src/store/search.ts";
import { scratchFolder } from "../helpers.ts";

const AT = "2026-12-13T09:00:00Z";

function lesson(db: DatabaseSync, id: string, body: string, label: "private" | "public"): void {
	putMemory(db, { id, kind: "lesson", body, label, at: AT });
}

describe("search", () => {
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

	it("ranks by BM25, and filters by label before the limit", () => {
		lesson(db, "p1", "rice with pasta", "public");
		lesson(db, "p2", "pasta pasta and pasta dish", "public");
		lesson(db, "x1", "pasta pasta pasta pasta pasta", "private");

		const publicOnly = search(db, "pasta", { labels: ["public"] });
		expect(publicOnly.map((hit) => hit.ref)).toEqual(["p2", "p1"]);
		expect(publicOnly[0]?.score).toBeLessThan(publicOnly[1]?.score ?? 0);

		// The private item ranks first overall, but a public search never sees it, even with a limit of one.
		expect(search(db, "pasta", { labels: ["public"], limit: 1 }).map((hit) => hit.ref)).toEqual(["p2"]);
		expect(search(db, "pasta", { labels: ["public", "private"], limit: 1 }).map((hit) => hit.ref)).toEqual(["x1"]);
	});

	it("quotes each word, so punctuation can't break the query", () => {
		lesson(db, "p1", "don't skip well-known rest days", "public");
		expect(search(db, "don't", { labels: ["public"] })).toHaveLength(1);
		expect(search(db, "well-known", { labels: ["public"] })).toHaveLength(1);
		expect(() => search(db, 'quoted "phrase" (x) * :', { labels: ["public"] })).not.toThrow();
	});

	it("finds nothing for an empty query or without labels", () => {
		lesson(db, "p1", "rice", "public");
		expect(search(db, "   ", { labels: ["public"] })).toEqual([]);
		expect(search(db, "rice", { labels: [] })).toEqual([]);
	});

	it("refuses a limit that isn't a whole number of 1 or more", () => {
		expect(() => search(db, "rice", { labels: ["public"], limit: 0 })).toThrow("whole number");
		expect(() => search(db, "rice", { labels: ["public"], limit: 1.5 })).toThrow("whole number");
	});
});
