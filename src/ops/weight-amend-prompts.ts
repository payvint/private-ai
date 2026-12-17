/**
 * The rules and goal the local model gets to read a follow-up to a weight (ticket 43). They are prose, so they sit in code next to the
 * op that uses them. The model answers in the schema given with the call (intake/change-schema.ts).
 */

export const CHANGE_RULES = [
	"You read one follow-up to a weight from a personal log. Return only the JSON of the schema.",
	"1. change is replace when the follow-up says the weight was another number, such as 'no, 72.0' or 'it was 72 kg'. Give value (a number copied from the follow-up) and unit ('kg' or 'lb').",
	"2. change is remove when the follow-up says the weight was not the person's own, such as 'that wasn't me'.",
	"3. change is none when the follow-up is not a change to the weight, such as a meal, a question or a new weight for another day.",
	"4. Never invent a number that is not in the follow-up.",
].join("\n");

/** What the model is told when the weight was removed already: it still reads the follow-up, but there is no weight to change. */
export const GONE_NEEDS = "The weight was removed already, so there is no current weight.";

export const CHANGE_GOAL = "Return change: replace, remove or none, with value and unit when it is replace.";
