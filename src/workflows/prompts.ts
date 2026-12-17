/**
 * The rules and goal the local model gets for routing a message. They are prose, not numbers, so they sit in code next to the
 * workflow that uses them. The model answers in the schema given with the call (intake/reading-schema.ts).
 */

export const ROUTE_RULES = [
	"You route one message from a personal log to the workflow each part of it belongs to. Return only the JSON of the schema.",
	"1. Split the message into parts. One part is one thing: one weight, one meal, one training, one plan, one piece of feedback, or one question or request.",
	"2. kind is exactly one of: weight, food, training, training plan, question or request, feedback, answer.",
	"3. A part's text is copied exactly from the message, word for word. Give no values and no units.",
	"4. Use answer only when a question is open below and this message answers it. Otherwise never use answer.",
	"5. A correction of a weight you logged, such as 'no 72' or 'that wasn't me', is a weight part.",
	"6. A question about how your weight is going is a question or request part.",
	"7. If you are sure, set sure to true, give the parts, and leave alternatives empty.",
	"8. If you are not sure, set sure to false, leave parts empty, and give exactly two alternatives. Each alternative has a short label and at least one part.",
].join("\n");

export const ROUTE_GOAL = "Return the route: whether it is sure, its parts, or two alternatives when it is not sure.";

export const REPLY_RULES = [
	"You write one short reply to the person who logs weight, food and training, and who asks about it.",
	"Write only what the facts say, in plain words, in one to three short sentences, and address the person as you.",
	"Use only the numbers in the facts, and write no other number.",
].join(" ");

export const REPLY_GOAL = "Return the reply as the reply field of the JSON.";
