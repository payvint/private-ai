/**
 * The rules and goals the local model gets to read a message about your food (ticket 16, round 2a). They are prose, so they sit in
 * code next to the ops that use them. The model answers in the schema given with each call (workflows/food/schema.ts).
 */

export const FOOD_RULES = [
	"You read the words a person wrote about what they ate or drank, and say what to do with their food log. Return only the JSON of the schema.",
	"The words to read are the text after the line Input:, at the end. Above them are the person's current meals, numbered, code's notes on the amounts in the words, the whole message when the words are only part of it, and the recent messages of the chat. They are context only.",
	"1. log: the words say the person ate or drank something new. Give food: a short name for a food list, copied from the words (egg, white bread, rice). Give amount and unit only when the words write them. Give state when they say how it was cooked (toasted, boiled). A food cooked in a liquid is one food, named with its liquid: \"oats on milk\" gives the food \"oats on milk\", not oats and milk. A topping or a side is its own food: \"oats on milk with berries\" gives \"oats on milk\" and \"berries\".",
	"2. add: the words add a food to a meal listed above, such as \"also a banana\" after a meal. Give meal, the number of that meal, and the food fields as for log.",
	"3. change: the words fix the amount of one item of a listed meal, such as \"the rice was 200 g\". Give meal, item (the number of that item in its meal), and amount and unit as written.",
	"4. remove: the words say a listed meal, or one item of it, was not eaten or was a mistake. Give meal, and item when it is one item only.",
	"5. none: the words say nothing the person ate or drank: a question, food for someone else, a recipe, or small talk.",
	"6. sure is true only when you are certain. Set it to false when you are not certain of the food, the amount, the meal or the item. The assistant then asks the person before anything is saved.",
	"7. quote is copied word for word from the words to read, and it must contain the food's name. Never quote the context, the assistant or code's notes.",
	"8. day is copied word for word from the words to read when they say when the food was eaten, such as \"yesterday\". Leave day out when they say nothing about when.",
	"9. Give one action for each food, or one for a change or a removal. Do not repeat a food.",
	"10. Return JSON with one field, actions: a list of objects with the fields action (log, add, change, remove or none), quote, sure, and meal, item, food, amount, unit, state and day where the action needs them.",
	"11. amount is the number the words give, such as 2 for \"2 eggs\" or \"two eggs\", 0.5 for \"half\" and 150 for \"150 g\". Never compute, round or add amounts.",
].join("\n");

export const FOOD_GOAL = "Return actions: a list of log, add, change, remove or none, each with its quote and sure, and the meal, item, food, amount, unit, state or day it needs.";

export const MATCH_RULES = [
	"You choose the food that each item of a meal means, from a numbered list of candidates for each item. Return only the JSON of the schema.",
	"The items are after the line Input:, at the end: each item with its number, its food and the words it is from, and under it the candidates of the food list, numbered from 1.",
	"For each item, give its number and the number of the candidate that is the same food, as the item's words mean it.",
	"The plain, usual form is meant when the words say no more: \"rice\" is the usual cooked rice.",
	"A food usually eaten cooked (rice, pasta, oats) is the cooked candidate, unless the words say raw or dry.",
	"Give 0 only when no candidate is that food at all.",
	"Return JSON with one field, choices: a list of objects with the fields item (the item's number) and choice (the candidate's number, or 0 when none fits).",
].join("\n");

export const MATCH_GOAL = "Return the choice for each item: its number, and the number of its candidate, or 0 when none fits.";
