/**
 * When a note is due (architecture, section 4; ticket 14). Pure: the clock and the facts come in as numbers, so each rule is a
 * test with a fake clock. Every time is in milliseconds.
 *
 * A working note is due one interval after the latest of the message, the last note and the last answer, so a note never
 * follows another in less than an interval, and a task that was away sends one catch-up note, not a burst.
 */

export interface NoteFacts {
	now: number;
	/** When the task started from its message. */
	start: number;
	/** The latest of the start, the last note and the last answer. */
	reference: number;
	/** When the task's step was queued, if it waits in a lane now. */
	queuedSince: number | undefined;
	/** The last note was "blocked", and no "resumed" has followed it. */
	blocked: boolean;
	/** The task waits for an answer or for something outside: no working note while it waits. */
	waiting: boolean;
	/** The night flag is on: no working notes. */
	night: boolean;
}

export interface RuleConfig {
	intervalMinutes: number;
	blockedAfterSeconds: number;
}

export type Due = { kind: "blocked" } | { kind: "resumed" } | { kind: "working"; minutes: number };

/** The one note a task is due now, or undefined. At most one note per task per check. */
export function dueNote(facts: NoteFacts, rules: RuleConfig): Due | undefined {
	if (facts.queuedSince !== undefined) return blockedDue(facts, rules);
	if (facts.blocked) return { kind: "resumed" };
	if (facts.waiting || facts.night) return undefined;
	return workingDue(facts, rules);
}

/** Blocked: its step has waited in a lane for more than the limit, and no blocked note has gone out for this wait. */
function blockedDue(facts: NoteFacts, rules: RuleConfig): Due | undefined {
	if (facts.queuedSince === undefined || facts.blocked) return undefined;
	return facts.now - facts.queuedSince > rules.blockedAfterSeconds * 1000 ? { kind: "blocked" } : undefined;
}

/** Working: one interval has passed since the reference. The minutes are whole minutes since the message, so they stay right
 * after a wait, when the reference moved. */
function workingDue(facts: NoteFacts, rules: RuleConfig): Due | undefined {
	if (facts.now - facts.reference < rules.intervalMinutes * 60_000) return undefined;
	return { kind: "working", minutes: Math.floor((facts.now - facts.start) / 60_000) };
}
