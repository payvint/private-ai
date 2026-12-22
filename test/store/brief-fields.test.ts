import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BRIEF_FIELDS_ID, briefFields } from "../../src/store/brief-fields.ts";
import { insertMemoryVersion } from "../../src/store/memory.ts";
import { testDatabase } from "../channels/telegram/fakes.ts";

const AT = "2026-12-16T09:00:00.000Z";

describe("the fields Claude may see: a private profile fact, read as the fields you allowed (ticket 19)", () => {
	let scratch: ReturnType<typeof testDatabase>;

	beforeEach(() => {
		scratch = testDatabase();
	});

	afterEach(() => {
		scratch.remove();
	});

	const store = (body: string, at = AT): void => {
		insertMemoryVersion(scratch.db, { id: "profile.briefFields", kind: "fact", body, label: "private", at });
	};

	it("is undefined until you have answered: ticket 20 asks the question then", () => {
		expect(briefFields(scratch.db)).toBeUndefined();
		expect(BRIEF_FIELDS_ID).toBe("profile.briefFields");
	});

	it("an answer of no fields is a list that is empty, which is not the same as no answer", () => {
		store("[]");
		expect(briefFields(scratch.db)).toEqual([]);
	});

	it("reads the allowed field names, in the order they are stored", () => {
		store(JSON.stringify(["distances", "goal"]));
		expect(briefFields(scratch.db)).toEqual(["distances", "goal"]);
	});

	it("the latest version is the setting: a change keeps the old one in the store", () => {
		store(JSON.stringify(["distances"]), "2026-12-15T09:00:00.000Z");
		store(JSON.stringify(["goal", "trend"]));
		expect(briefFields(scratch.db)).toEqual(["goal", "trend"]);
	});

	it("a body that is not a list of known field names fails closed: no answer, so nothing is public", () => {
		store("not json");
		expect(briefFields(scratch.db)).toBeUndefined();
		store(JSON.stringify({ goal: true }));
		expect(briefFields(scratch.db)).toBeUndefined();
		store(JSON.stringify(["goal", "heartRate"]));
		expect(briefFields(scratch.db)).toBeUndefined();
	});
});
