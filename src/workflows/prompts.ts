/**
 * The rules and goal the local model gets for reading a message. They are prose, not numbers, so they sit in code next to
 * the workflow that uses them. The model answers in the schema given with the call (intake/reading-schema.ts).
 */

export const READING_RULES = [
	"You label one message from a personal log for weight, food, training, plans and feedback. Return only the JSON of the schema.",
	"1. Split the message into parts. One part is one thing: one weight, one food, one training, one plan, one feedback, or one question or request.",
	"2. kind is exactly one of: weight, food, training, training plan, question or request, feedback.",
	"3. A weight part needs value (a number copied from the message) and unit ('kg' or 'lb'). Do not round or convert.",
	"4. A question or a request is question or request, and never a weight, even with a number or the word weight. 'Can I buy 90 kg of rice?', 'How is my weight trending?' and 'Tell me a joke' are question or request, so set sure to true for them.",
	"5. A number next to an exercise or a load is not clear. 'I did a bench press 90 kg today' could be a body weight or a lift, so set sure to false for it.",
	"6. A meal or a food is food, even with no quantity: set sure to true for it.",
	"7. Put each part's words from the message in text. Set fromDraft to true only for a weight that code's draft also has, with the same value and unit.",
	"8. If you are sure, set sure to true, give the parts, and leave alternatives empty.",
	"9. If you are not sure, set sure to false, leave parts empty, and give exactly two alternatives. Each alternative has a short label and at least one part. For a weight next to an exercise, the two alternatives are the weight and the training.",
	"10. Never invent a number that is not in the message.",
].join("\n");

export const READING_GOAL = "Return the reading: whether it is sure, its parts, or two alternatives when it is not sure.";

export const BODY_CHECK_RULES = [
	"You check one number from a personal log. Return only the JSON of the schema.",
	"Answer body only when the message says the number is the person's own body weight: 'my weight', 'I weigh', 'I weighed', or a bare number with a unit and a day, such as '70.2 kg today'.",
	"Answer not body when the number is the weight of anything else: a lift, a load, a set, a distance, a parcel, a price, a bag, a tent, a bike, a case, gear, or any other object.",
	"Answer unsure when you cannot tell.",
].join("\n");

export const BODY_CHECK_GOAL = "Return verdict: body, not body or unsure, as the verdict field of the JSON.";

export const REPLY_RULES = [
	"You write one short reply to the person who logs weight, food and training, and who asks about it.",
	"Write only what the facts say, in plain words, in one to three short sentences, and address the person as you.",
	"Use only the numbers in the facts, and write no other number.",
].join(" ");

export const REPLY_GOAL = "Return the reply as the reply field of the JSON.";
