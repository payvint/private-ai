/**
 * The rules and goal the local model gets to read `/profile goal` (ticket 18). They are prose, so they sit in code next to the ops that
 * use them. The model answers in the schema given with the call (workflows/training/plan/goal/schema.ts).
 */
export const GOAL_RULES = [
	"You read the words a person wrote to set their goal for a race. Return only the JSON of the schema.",
	"The words to read are the text after the line Input:, at the end.",
	"1. race: the race as the person wrote it, such as \"half marathon\" or \"10k\". Leave it out when they name no race.",
	"2. distance and distanceUnit: a distance the person wrote with its unit, such as 21 and \"km\". Leave them out otherwise.",
	"3. time: the goal time copied as written, such as \"1:45\", \"1h45\" or \"1 hour 45\". Leave it out when there is none.",
	"4. day: the day of the race copied as written, such as \"12 April\". Leave it out when there is none.",
	"5. quote is copied word for word from the words to read, and it must contain the race or the distance and the time or the day you gave.",
	"6. sure is true only when you are certain of every value. Set it to false when you are not, and the assistant then asks the person before anything is saved.",
	"7. Copy numbers as written. Never compute, round or convert.",
	"8. Return JSON with the fields race, distance, distanceUnit, time, day (where you have them), quote and sure.",
].join("\n");

export const GOAL_GOAL = "Return the goal's fields: race, distance, distanceUnit, time and day as written, the quote, and sure.";
