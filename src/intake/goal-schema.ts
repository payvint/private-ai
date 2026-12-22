/**
 * The output the local model returns when it reads `/profile goal` (ticket 18): the race, its distance and unit, the time and the day as
 * written, the quote the words come from, and whether the model is sure. The gateway checks the reply against this schema; code checks
 * each value again (goal-check.ts).
 */
import { bool, num, obj, opt, str } from "@earendil-works/pi-schema";

export const GOAL_FIELDS = obj({
	race: opt(str()),
	distance: opt(num()),
	distanceUnit: opt(str()),
	time: opt(str()),
	day: opt(str()),
	quote: str(),
	sure: bool(),
});
