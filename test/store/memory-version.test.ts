import { describe, expect, it } from "vitest";
import { insertMemoryVersion, memoryVersions, putMemory } from "../../src/store/memory.ts";
import { transaction } from "../../src/store/transaction.ts";
import { testDatabase } from "../channels/telegram/fakes.ts";

const entry = { id: "profile.goal", kind: "fact" as const, body: "{}", label: "private" as const, at: "2026-12-15T08:00:00.000Z" };

describe("insertMemoryVersion: a version without a transaction of its own", () => {
	it("joins the transaction it is called in, so a failure in that transaction takes the version back", () => {
		const { db, remove } = testDatabase();
		try {
			expect(() =>
				transaction(db, () => {
					insertMemoryVersion(db, entry);
					throw new Error("stop");
				}),
			).toThrow("stop");
			expect(memoryVersions(db, "profile.goal")).toEqual([]);
		} finally {
			remove();
		}
	});

	it("putMemory still writes a version on its own and returns its number", () => {
		const { db, remove } = testDatabase();
		try {
			expect(putMemory(db, entry)).toBe(1);
			expect(putMemory(db, { ...entry, body: "{\"race\":\"5k\"}" })).toBe(2);
			expect(memoryVersions(db, "profile.goal")).toHaveLength(2);
		} finally {
			remove();
		}
	});
});
