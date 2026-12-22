import { describe, expect, it } from "vitest";
import { TRAINING_ACTIONS } from "../../../../src/workflows/training/log/schema.ts";
import { checkAgainst } from "../../../../src/models/schema.ts";

describe("the training reader's output (ticket 17): a list of actions, each with its quote and whether it is sure", () => {
	it("a list of logs and a none is given back as it was sent", () => {
		const value = {
			actions: [
				{ action: "log", sport: "strength", exercise: "pull ups", reps: [10, 10, 10], quote: "pull ups 10, 10, 10", sure: true },
				{ action: "none", quote: "thanks", sure: true },
			],
		};
		expect(checkAgainst(TRAINING_ACTIONS, value)).toEqual({ ok: true, value });
	});

	it("a change of a shown training's field, and a removal, are accepted", () => {
		const change = { action: "change", record: 1, field: "reps", value: 12, quote: "it was 12 reps", sure: false };
		const remove = { action: "remove", record: 2, quote: "no, drop the run", sure: true };
		expect(checkAgainst(TRAINING_ACTIONS, { actions: [change, remove] })).toEqual({ ok: true, value: { actions: [change, remove] } });
	});

	it("an action with no quote, or with an unknown kind, is refused", () => {
		expect(checkAgainst(TRAINING_ACTIONS, { actions: [{ action: "log", sure: true }] }).ok).toBe(false);
		expect(checkAgainst(TRAINING_ACTIONS, { actions: [{ action: "sleep", quote: "x", sure: true }] }).ok).toBe(false);
	});
});
