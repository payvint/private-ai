/**
 * The training brief op (ticket 19): builds your brief from your goal and your trainings, on the Mac. Its public lines are the lines of
 * the fields you approved, and its private lines are the rest, with a line saying so when you have not answered yet. Ticket 20 sends the
 * public part to Claude. No model, no effect: the brief is code's.
 */
import { CONFIG } from "../config.ts";
import type { Op } from "../core/ops.ts";
import { buildBrief, splitBrief } from "../intake/training-brief.ts";
import { briefFields } from "../store/brief-fields.ts";
import { currentGoal } from "../store/goal.ts";
import { trainingsSince } from "../store/trainings.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import { op } from "./food-reader.ts";

const DAY_MS = 86_400_000;

/** The brief op: the public lines (of the approved fields), the private lines, and whether the fields question is still open. */
export function briefOp(deps: WorkflowDeps): Op {
	return op({
		name: "training.brief",
		label: "building your training brief",
		inputs: {},
		outputs: { publicLines: "public", privateLines: "private", needsFields: "private" },
		run: async () => {
			const now = deps.now().toISOString();
			// One week more than the brief sums up, so the week at its start is whole.
			const since = new Date(Date.parse(now) - (CONFIG.training.brief.weeks + 1) * 7 * DAY_MS).toISOString();
			const allowed = briefFields(deps.db);
			const items = buildBrief({ now, zone: deps.zone, goal: currentGoal(deps.db), trainings: trainingsSince(deps.db, since) });
			const parts = splitBrief(items, allowed);
			const unanswered = allowed === undefined ? [CONFIG.training.brief.texts.unanswered] : [];
			return { publicLines: parts.public, privateLines: [...unanswered, ...parts.private], needsFields: allowed === undefined };
		},
	});
}
