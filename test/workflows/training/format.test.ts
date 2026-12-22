import { describe, expect, it } from "vitest";
import { paceText, speedText, timeText, trainingText } from "../../../src/workflows/training/format.ts";

describe("the pace, speed and time texts (ticket 17)", () => {
	it("pace is per kilometre, to the second, as minutes and seconds", () => {
		expect(paceText(3300, 10)).toBe("5:30");
		expect(paceText(1000, 3)).toBe("5:33");
		expect(paceText(299.6, 1)).toBe("5:00");
	});

	it("speed is kilometres per hour with one decimal", () => {
		expect(speedText(3300, 10)).toBe("10.9");
		expect(speedText(1800, 6)).toBe("12.0");
	});

	it("time is minutes and seconds, or hours too from one hour", () => {
		expect(timeText(3300)).toBe("55:00");
		expect(timeText(5400)).toBe("1:30:00");
		expect(timeText(65)).toBe("1:05");
	});
});

describe("the reply line for a training, from the texts in config (ticket 17)", () => {
	const set = (exercise: string, reps: number, kg?: number) => ({ exercise, reps, ...(kg === undefined ? {} : { kg }) });

	it("strength: sets with the same reps are one count, and the load is named when every set has it", () => {
		expect(trainingText({ sport: "strength", words: "x", sets: [set("pull ups", 10), set("pull ups", 10), set("pull ups", 10)] })).toBe(
			"Logged: pull ups 3 × 10.",
		);
		expect(trainingText({ sport: "strength", words: "x", sets: [set("bench press", 8, 60), set("bench press", 8, 60), set("bench press", 8, 60)] })).toBe(
			"Logged: bench press 3 × 8 at 60 kg.",
		);
	});

	it("strength: reps that differ are listed, and each exercise has its own load", () => {
		expect(trainingText({ sport: "strength", words: "x", sets: [set("pull ups", 10), set("pull ups", 10), set("pull ups", 8)] })).toBe(
			"Logged: pull ups 10, 10, 8.",
		);
		expect(
			trainingText({
				sport: "strength",
				words: "x",
				sets: [set("pull ups", 10), set("pull ups", 10), set("squats", 5, 100), set("squats", 5, 100)],
			}),
		).toBe("Logged: pull ups 2 × 10; squats 2 × 5 at 100 kg.");
	});

	it("strength: a hold is its seconds", () => {
		expect(trainingText({ sport: "strength", words: "x", sets: [{ exercise: "plank", seconds: 60 }] })).toBe("Logged: plank 60 s.");
	});

	it("cardio: a run has distance, time, pace and heart rate", () => {
		expect(trainingText({ sport: "run", words: "x", distanceKm: 10, seconds: 3300, hr: 142, sets: [] })).toBe(
			"Logged: run 10.0 km in 55:00 (5:30 /km), HR 142.",
		);
	});

	it("cardio: a ride shows speed, and a swim shows its pace per 100 m", () => {
		expect(trainingText({ sport: "ride", words: "x", distanceKm: 30, seconds: 5400, sets: [] })).toBe("Logged: ride 30.0 km in 1:30:00 (20.0 km/h).");
		expect(trainingText({ sport: "swim", words: "x", distanceKm: 1, seconds: 1800, sets: [] })).toBe("Logged: swim 1.0 km in 30:00 (3:00 /100 m).");
	});

	it("cardio: a swim shows its pace per 100 m, with no km pace and no speed (ticket 17, round C)", () => {
		expect(trainingText({ sport: "swim", words: "x", distanceKm: 1.5, seconds: 1920, sets: [] })).toBe("Logged: swim 1.5 km in 32:00 (2:08 /100 m).");
	});

	it("cardio: a run shows its pace per km and a ride its speed, not a pace per 100 m (ticket 17, round C)", () => {
		expect(trainingText({ sport: "run", words: "x", distanceKm: 5, seconds: 1500, sets: [] })).toBe("Logged: run 5.0 km in 25:00 (5:00 /km).");
		expect(trainingText({ sport: "ride", words: "x", distanceKm: 20, seconds: 3600, sets: [] })).toBe("Logged: ride 20.0 km in 1:00:00 (20.0 km/h).");
	});

	it("holds: the same seconds are a count, different seconds are listed, and one hold is its seconds (ticket 17, round C)", () => {
		const hold = (seconds: number) => ({ exercise: "x", seconds });
		expect(trainingText({ sport: "strength", words: "x", sets: Array.from({ length: 10 }, () => hold(15)) })).toBe("Logged: x 10 × 15 s.");
		expect(trainingText({ sport: "strength", words: "x", sets: [hold(60), hold(45)] })).toBe("Logged: x 60, 45 s.");
		expect(trainingText({ sport: "strength", words: "x", sets: [hold(60)] })).toBe("Logged: x 60 s.");
	});

	it("cardio: a swim with no distance or no time has no pace per 100 m", () => {
		expect(trainingText({ sport: "swim", words: "x", seconds: 1800, sets: [] })).toBe("Logged: swim in 30:00.");
		expect(trainingText({ sport: "swim", words: "x", distanceKm: 1, sets: [] })).toBe("Logged: swim 1.0 km.");
	});

	it("cardio: a part that is missing is left out, and so is the pace without both distance and time", () => {
		expect(trainingText({ sport: "run", words: "x", seconds: 1800, sets: [] })).toBe("Logged: run in 30:00.");
		expect(trainingText({ sport: "run", words: "x", distanceKm: 5, sets: [] })).toBe("Logged: run 5.0 km.");
		expect(trainingText({ sport: "walk", words: "x", hr: 110, sets: [] })).toBe("Logged: walk HR 110.");
	});
});

describe("the reply line, edge cases (ticket 17)", () => {
	const set = (exercise: string, reps: number, kg?: number) => ({ exercise, reps, ...(kg === undefined ? {} : { kg }) });

	it("one set is its reps, not a count", () => {
		expect(trainingText({ sport: "strength", words: "x", sets: [set("pull ups", 10)] })).toBe("Logged: pull ups 10.");
	});

	it("sets with different loads show no load, and a load with a decimal keeps it", () => {
		expect(trainingText({ sport: "strength", words: "x", sets: [set("bench press", 8, 60), set("bench press", 8, 62.5)] })).toBe(
			"Logged: bench press 2 × 8.",
		);
		expect(trainingText({ sport: "strength", words: "x", sets: [set("bench press", 8, 62.5), set("bench press", 8, 62.5)] })).toBe(
			"Logged: bench press 2 × 8 at 62.5 kg.",
		);
	});

	it("holds of one exercise are listed in seconds", () => {
		expect(
			trainingText({
				sport: "strength",
				words: "x",
				sets: [
					{ exercise: "plank", seconds: 60 },
					{ exercise: "plank", seconds: 45 },
				],
			}),
		).toBe("Logged: plank 60, 45 s.");
	});

	it("a walk and a hike show a pace per kilometre, as a run does", () => {
		expect(trainingText({ sport: "walk", words: "x", distanceKm: 5, seconds: 3000, sets: [] })).toBe("Logged: walk 5.0 km in 50:00 (10:00 /km).");
		expect(trainingText({ sport: "hike", words: "x", distanceKm: 5, seconds: 3000, sets: [] })).toBe("Logged: hike 5.0 km in 50:00 (10:00 /km).");
	});
});
