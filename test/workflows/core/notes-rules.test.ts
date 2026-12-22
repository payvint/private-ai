import { describe, expect, it } from "vitest";
import { dueNote, type NoteFacts, type RuleConfig } from "../../../src/workflows/core/notes-rules.ts";

const MIN = 60_000;
const RULES: RuleConfig = { intervalMinutes: 10, blockedAfterSeconds: 60 };

/** Facts for a task that started at zero, has no notes and no wait, unless overridden. */
function facts(over: Partial<NoteFacts> = {}): NoteFacts {
	return { now: 0, start: 0, reference: 0, queuedSince: undefined, blocked: false, waiting: false, night: false, ...over };
}

describe("when a working note is due", () => {
	it("is not due before one interval after the reference", () => {
		expect(dueNote(facts({ now: 9 * MIN }), RULES)).toBeUndefined();
	});

	it("is due at one interval, with the whole intervals since the message", () => {
		expect(dueNote(facts({ now: 10 * MIN }), RULES)).toEqual({ kind: "working", minutes: 10 });
	});

	it("counts from the reference for when it is due, and from the message for the minutes", () => {
		expect(dueNote(facts({ now: 19 * MIN, reference: 10 * MIN }), RULES)).toBeUndefined();
		expect(dueNote(facts({ now: 20 * MIN, reference: 10 * MIN }), RULES)).toEqual({ kind: "working", minutes: 20 });
	});

	it("after a long absence, is one note with the whole minutes since the message", () => {
		expect(dueNote(facts({ now: 45 * MIN }), RULES)).toEqual({ kind: "working", minutes: 45 });
	});

	it("after a wait that moved the reference, the minutes still count from the message", () => {
		// Blocked at one minute, resumed at eight: the next note is due at eighteen, and says eighteen.
		expect(dueNote(facts({ now: 18 * MIN, reference: 8 * MIN }), RULES)).toEqual({ kind: "working", minutes: 18 });
	});
});

describe("what holds a working note back", () => {
	it("a task that waits for an answer or for something outside gets none", () => {
		expect(dueNote(facts({ now: 30 * MIN, waiting: true }), RULES)).toBeUndefined();
	});

	it("the night flag holds working notes back", () => {
		expect(dueNote(facts({ now: 30 * MIN, night: true }), RULES)).toBeUndefined();
	});

	it("a task that is blocked gets no working note", () => {
		expect(dueNote(facts({ now: 30 * MIN, queuedSince: 0 }), RULES)).toEqual({ kind: "blocked" });
		expect(dueNote(facts({ now: 30 * MIN, queuedSince: 0, blocked: true }), RULES)).toBeUndefined();
	});
});

describe("when a blocked note is due", () => {
	it("is not due while the step has waited a minute or less", () => {
		expect(dueNote(facts({ now: 60_000, queuedSince: 0 }), RULES)).toBeUndefined();
	});

	it("is due once the step has waited more than a minute", () => {
		expect(dueNote(facts({ now: 61_000, queuedSince: 0 }), RULES)).toEqual({ kind: "blocked" });
	});

	it("is not sent again for the same wait", () => {
		expect(dueNote(facts({ now: 61_000, queuedSince: 0, blocked: true }), RULES)).toBeUndefined();
	});
});

describe("when a resumed note is due", () => {
	it("is due once the blocked task is no longer queued, even while it waits", () => {
		expect(dueNote(facts({ now: 5 * MIN, blocked: true, waiting: true }), RULES)).toEqual({ kind: "resumed" });
	});

	it("is not due while the step is still queued", () => {
		expect(dueNote(facts({ now: 5 * MIN, queuedSince: 4 * MIN, blocked: true }), RULES)).toBeUndefined();
	});
});
