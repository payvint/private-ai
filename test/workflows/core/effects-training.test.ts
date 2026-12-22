import { afterEach, describe, expect, it } from "vitest";
import type { WorkflowDeps } from "../../../src/workflows/core/deps.ts";
import { effectsFor, recordingEffects } from "../../../src/workflows/core/effects.ts";
import { createTask } from "../../../src/store/tasks.ts";
import { memoryVersions } from "../../../src/store/memory.ts";
import { trainingsOf } from "../../../src/store/trainings.ts";
import { fakeLog, testDatabase } from "../../channels/telegram/fakes.ts";
import { fakeChat } from "../fakes.ts";

const AT = Date.UTC(2026, 11, 15, 8);

function setup() {
	const scratch = testDatabase();
	const chat = fakeChat();
	const deps: WorkflowDeps = {
		db: scratch.db,
		log: fakeLog(),
		gateway: () => {
			throw new Error("no model in these tests");
		},
		now: () => new Date(AT),
		ports: { notify: chat.notify, react: chat.react },
		runtime: () => {
			throw new Error("no runtime in these tests");
		},
	};
	return { scratch, deps, db: scratch.db };
}

const run = { sport: "run", words: "ran 5 km", sets: [], distanceKm: 5 };

describe("the training effects (ticket 17, round C): each call is stored once per step, and a change supersedes one training by its id", () => {
	let cleanup: () => void = () => {};
	afterEach(() => cleanup());

	it("two storeTraining calls in one step store two trainings, and a step that runs again stores nothing more", () => {
		const { scratch, deps, db } = setup();
		cleanup = scratch.remove;
		createTask(db, { id: "5", plan: {}, at: new Date(AT).toISOString() });
		const strength = { sport: "strength", words: "pull ups 10", sets: [{ exercise: "pull ups", reps: 10 }] };
		const first = effectsFor(deps, 5, "store");
		first.storeTraining("2026-12-15T12:00:00.000Z", run);
		first.storeTraining("2026-12-15T12:00:00.000Z", strength);
		expect(trainingsOf(db, "5").map((row) => row.sport)).toEqual(["run", "strength"]);
		const again = effectsFor(deps, 5, "store");
		again.storeTraining("2026-12-15T12:00:00.000Z", run);
		again.storeTraining("2026-12-15T12:00:00.000Z", strength);
		expect(trainingsOf(db, "5")).toHaveLength(2);
	});

	it("two putFact calls in one step write two versions of the fact, and a step that runs again writes no more", () => {
		const { scratch, deps, db } = setup();
		cleanup = scratch.remove;
		createTask(db, { id: "5", plan: {}, at: new Date(AT).toISOString() });
		const first = effectsFor(deps, 5, "goal");
		first.putFact("profile.goal", '{"race":"5k"}');
		first.putFact("profile.goal", '{"race":"10k"}');
		expect(memoryVersions(db, "profile.goal").map((version) => version.body)).toEqual(['{"race":"5k"}', '{"race":"10k"}']);
		const again = effectsFor(deps, 5, "goal");
		again.putFact("profile.goal", '{"race":"5k"}');
		again.putFact("profile.goal", '{"race":"10k"}');
		expect(memoryVersions(db, "profile.goal")).toHaveLength(2);
	});

	it("supersedeTraining changes the training by its id, once per step, and a removal supersedes with nothing added", () => {
		const { scratch, deps, db } = setup();
		cleanup = scratch.remove;
		for (const id of ["5", "6", "7"]) createTask(db, { id, plan: {}, at: new Date(AT).toISOString() });
		effectsFor(deps, 5, "store").storeTraining("2026-12-15T12:00:00.000Z", run);
		const runId = trainingsOf(db, "5")[0]?.id ?? 0;
		effectsFor(deps, 6, "fix").supersedeTraining(runId, { at: "2026-12-15T12:00:00.000Z", training: { ...run, distanceKm: 6 } });
		effectsFor(deps, 6, "fix").supersedeTraining(runId, { at: "2026-12-15T12:00:00.000Z", training: { ...run, distanceKm: 6 } });
		expect(trainingsOf(db, "5")[0]?.supersededBy).toBe("6");
		expect(trainingsOf(db, "6")).toHaveLength(1);
		expect(trainingsOf(db, "6")[0]?.distanceKm).toBe(6);
		const replacedId = trainingsOf(db, "6")[0]?.id ?? 0;
		effectsFor(deps, 7, "remove").supersedeTraining(replacedId, undefined);
		expect(trainingsOf(db, "6")[0]?.supersededBy).toBe("7");
		expect(trainingsOf(db, "7")).toEqual([]);
		const recording = recordingEffects();
		recording.effects.storeTraining("2026-12-15T12:00:00.000Z", run);
		recording.effects.supersedeTraining(runId, undefined);
		expect(recording.calls.map((call) => call.kind)).toEqual(["storeTraining", "supersedeTraining"]);
	});
});
