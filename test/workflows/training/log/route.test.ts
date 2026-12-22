import { afterEach, describe, expect, it } from "vitest";
import { actions, byShape, harness, type Harness, part, waitFor } from "../../harness.ts";

let h: Harness | undefined;

afterEach(async () => {
	await h?.close();
	h = undefined;
});

/** A router answer that is sure, with its parts as [workflow, words] pairs. */
const sure = (...parts: Array<[string, string]>) => ({ sure: true, parts: parts.map(([kind, text]) => part(kind, text)), alternatives: [] });

/** The stored trainings' sports, in order. */
const sports = (): string[] => (h?.db.prepare("SELECT sport FROM trainings ORDER BY id").all() ?? []).map((row) => String(row.sport));

/** The stored weights, in kilograms. */
const weights = (): number[] => (h?.db.prepare("SELECT kg FROM weights ORDER BY id").all() ?? []).map((row) => Number(row.kg));

describe("the router splits a training from the rest of a message", () => {
	it("bench press 120 kg, I weigh 80 kg: the lift is a training with its load, and 80 is the person's weight", async () => {
		h = await harness(
			byShape(
				[sure(["training", "bench press 120 kg"], ["weight", "I weigh 80 kg"])],
				[actions({ action: "log", exercise: "bench press", kg: 120, quote: "bench press 120 kg" }), actions({ action: "log", value: 80, unit: "kg", quote: "I weigh 80 kg" })],
			),
		);
		await h.workflows.take(h.message(10, "bench press 120 kg, I weigh 80 kg"));
		await waitFor(() => sports().length === 1 && weights().length === 1);
		expect(sports()).toEqual(["strength"]);
		expect(weights()).toEqual([80]);
	});

	it("ran 5 km, how is my weight going?: the run is logged, and the question gets its own answer", async () => {
		h = await harness(
			byShape(
				[sure(["training", "ran 5 km"], ["question or request", "how is my weight going?"])],
				[actions({ action: "log", sport: "run", distance: 5, distanceUnit: "km", quote: "ran 5 km" })],
			),
		);
		await h.workflows.take(h.message(10, "ran 5 km, how is my weight going?"));
		await waitFor(() => sports().length === 1);
		expect(sports()).toEqual(["run"]);
		expect(h.sent.at(-1)?.text).toContain("Logged: run 5.0 km.");
	});
});
