import { describe, expect, it } from "vitest";
import { bind } from "../../src/intake/binding.ts";

describe("the binding rules, in order", () => {
	it("a reply to one task goes to that task, before any command", () => {
		expect(bind({ replyTasks: ["7"], command: "weight" })).toEqual({ rule: "reply", task: "7" });
	});

	it("a reply to a message of several tasks is reported, not guessed", () => {
		expect(bind({ replyTasks: ["7", "8"] })).toEqual({ rule: "several", tasks: ["7", "8"] });
	});

	it("a command starts its workflow", () => {
		expect(bind({ command: "food" })).toEqual({ rule: "command", command: "food" });
	});

	it("anything else is read by the router: a message is not joined to a task by when it was sent", () => {
		expect(bind({})).toEqual({ rule: "read" });
		expect(bind({ replyTasks: [] })).toEqual({ rule: "read" });
	});
});
