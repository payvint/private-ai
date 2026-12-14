import { describe, expect, it } from "vitest";
import { CLASSES } from "../../src/core/classes.ts";

describe("the classes of work", () => {
	it("are the four classes, in the order a lane starts them", () => {
		expect(CLASSES).toEqual(["answer", "scheduled", "background", "coding"]);
	});
});
