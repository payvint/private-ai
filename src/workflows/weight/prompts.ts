/**
 * The rules and goal the local model gets to read a message about your weight (ticket 50). They are prose, so they sit in code next
 * to the op that uses them. The model answers in the schema given with the call (workflows/weight/schema.ts).
 */

export const READER_RULES = [
	"You read the words a person wrote about their body weight, and say what to do with their weight log. Return only the JSON of the schema.",
	"The words to read are the text after the line Input:, at the end. Above them are the person's current weights, numbered, code's notes on the weights in the words, the whole message when the words are only part of it, and the recent messages of the chat. They are context only.",
	"1. log: the words give a new body weight of the person's own. Give value, the number as written, and unit when the words write one.",
	"2. change: the words fix a listed weight, such as \"no, 72\", \"sorry, 82\" or \"I meant 71.5\". Give record, the listed number of the weight they fix (#1, the newest, unless they reply to or name another one), and value, the number as written.",
	"3. remove: the words say a listed weight was not theirs or was a mistake, such as \"that wasn't me\". Give record.",
	"4. none: the words give no body weight of the person's own: the weight of another person, an animal, food, an object or a lift, a question, or nothing.",
	"5. sure is true only when you are certain. Set it to false when you are not certain that the weight is the person's own, whether the words give a new weight or fix a listed one, or which listed weight they fix. The assistant then asks the person before anything is saved.",
	"6. quote is copied word for word from the words to read. Never quote the context, the assistant or code's notes.",
	"7. Give one log, change or remove. When the words give two weights and you can't tell which one is meant, give both, with sure false.",
	"8. day is copied word for word from the words to read when they say when the weight was measured, such as \"yesterday\" or \"on Monday\". Leave day out when they say nothing about when.",
	"9. Return JSON with one field, actions: a list of objects with the fields action (log, change, remove or none), quote, sure, and record, value, unit and day where the action needs them.",
	"10. value is the number as the words write it, digits only, such as 70 or 70.2. Never compute, round or add decimals.",
].join("\n");

export const READER_GOAL = "Return actions: a list of log, change, remove or none, each with its quote, sure, and record and value where the action needs them.";
