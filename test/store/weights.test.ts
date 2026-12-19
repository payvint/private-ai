import { afterEach, describe, expect, it } from "vitest";
import { createTask } from "../../src/store/tasks.ts";
import { recentWeights, recordWeight, weightsSince } from "../../src/store/weights.ts";
import { testDatabase } from "../channels/telegram/fakes.ts";

describe("the weights are ordered by the time they were measured, so a late weight lands in its place (ticket 53)", () => {
	const scratch = testDatabase();

	afterEach(() => {
		scratch.remove();
	});

	it("a weight logged late for an earlier day comes before the later ones, in weightsSince and recentWeights", () => {
		for (const id of ["t1", "t2", "t3"]) createTask(scratch.db, { id, plan: {}, at: "2026-12-16T09:00:00.000Z" });
		recordWeight(scratch.db, { task: "t1", at: "2026-12-15T08:00:00.000Z", kg: 70.2 });
		recordWeight(scratch.db, { task: "t2", at: "2026-12-16T08:00:00.000Z", kg: 71 });
		// Logged last, but measured on the 14th: it is the oldest weight, not the newest.
		recordWeight(scratch.db, { task: "t3", at: "2026-12-14T08:00:00.000Z", kg: 74 });
		expect(weightsSince(scratch.db, "2026-12-01T00:00:00.000Z").map((row) => row.kg)).toEqual([74, 70.2, 71]);
		expect(recentWeights(scratch.db, 5).map((row) => row.kg)).toEqual([71, 70.2, 74]);
	});
});
