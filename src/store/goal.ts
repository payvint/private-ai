/**
 * Your goal in the profile (ticket 18): a private fact, kept as versions, so a new goal keeps the old one. The fact's body is the
 * goal as JSON. This file reads the current one.
 */
import type { DatabaseSync } from "node:sqlite";
import type { Goal } from "../workflows/training/plan/goal/format.ts";
import { getMemory } from "./memory.ts";

/** The memory item that holds your goal. */
export const GOAL_ID = "profile.goal";

/** Your current goal, or undefined when you have set none. */
export function currentGoal(db: DatabaseSync): Goal | undefined {
	const item = getMemory(db, GOAL_ID);
	return item === undefined ? undefined : (JSON.parse(item.body) as Goal);
}
