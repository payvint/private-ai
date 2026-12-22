/**
 * The rules and goal the local model gets to read a message about your training (ticket 17, round B). They are prose, so they sit in
 * code next to the ops that use them. The model answers in the schema given with each call (workflows/training/log/schema.ts).
 */
export const TRAINING_RULES = [
	"You read the words a person wrote about a workout they did, and say what to do with their training log. Return only the JSON of the schema.",
	"The words to read are the text after the line Input:, at the end. Above them are the person's current trainings, numbered, code's notes on the numbers in the words, the whole message when the words are only part of it, and the recent messages of the chat. They are context only.",
	"1. log: the words say the person did a workout: one log for each exercise of a strength training, or one log for each cardio session (a run, a ride, a walk, a swim). Give exercise and its reps, sets, kg and time for a strength exercise; give sport, distance, distanceUnit, time and hr for a cardio session.",
	"2. change: the words fix one value of a listed training, such as \"it was 12 reps\". Give record (the number of that training), field (reps, kg, distance, time or hr) and value as written.",
	"3. remove: the words say a listed training was not done or was a mistake. Give record.",
	"4. none: the words say nothing the person did: a question, a plan, someone else's workout, or small talk.",
	"5. sure is true only when you are certain. Set it to false when you are not certain of the exercise, a number, the training or the day. The assistant then asks the person before anything is saved.",
	"6. quote is copied word for word from the words to read, and it must contain the exercise or the sport. Never quote the context, the assistant or code's notes.",
	"7. day is copied word for word from the words to read when they say when the workout was done, such as \"yesterday\". Leave day out when they say nothing about when.",
	"8. reps lists the reps of each set in order, as written: \"pull ups 10, 10, 10\" gives [10, 10, 10]. Give sets only when the words write the number of sets, as in \"3x10\": then reps is [10] and sets 3. Leave sets out for a list of reps. A hold such as a plank in seconds goes in time.",
	"9. Copy numbers as written. Never compute, round or add: no pace, no speed, no totals, no average. time is copied as written, such as \"55 min\", \"1h30\" or \"25:30\".",
	"10. Give one log for each exercise, and one for each cardio session. Do not repeat an exercise or a session.",
	"11. Return JSON with one field, actions: a list of objects with the fields action (log, change, remove or none), quote, sure, and the record, sport, exercise, reps, sets, kg, distance, distanceUnit, time, hr, felt, field, value or day where the action needs them.",
	"12. felt is how the person said it went, copied from the words, such as \"did well\" or \"last one was very hard\", for the exercise it follows. Leave felt out when the words say nothing about how it went.",
	"13. The digits rule: a number is a digit only when the words write it as a digit or as a number word such as \"ten\". Never turn a word into a number that the words do not give.",
].join("\n");

export const TRAINING_GOAL = "Return actions: a list of log, change, remove or none, each with its quote and sure, and the record, exercise, reps, sets, kg, distance, time, hr, felt or day it needs.";
