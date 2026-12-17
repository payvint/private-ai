import { describe, expect, it } from "vitest";
import { bind } from "../../src/intake/binding.ts";

describe("the binding rules, in order", () => {
	it("rule 2: a reply to one task goes to that task, before any command or waiting question", () => {
		expect(bind({ replyTasks: ["7"], command: "weight", recentLog: "5", waiting: { question: 1, task: "3" } })).toEqual({
			rule: "reply",
			task: "7",
		});
	});

	it("rule 2: a reply to a message of several tasks is reported, not guessed", () => {
		expect(bind({ replyTasks: ["7", "8"] })).toEqual({ rule: "several", tasks: ["7", "8"] });
	});

	it("rule 3: a command starts a task, before a recent log task or a waiting question", () => {
		expect(bind({ command: "food", recentLog: "5", waiting: { question: 1, task: "3" } })).toEqual({
			rule: "command",
			command: "food",
		});
	});

	it("rule 5: a message within the window of a log task goes to that task", () => {
		expect(bind({ recentLog: "5" })).toEqual({ rule: "recent", task: "5" });
	});

	it("the one waiting question gets a typed message before a recent log task (ticket 43)", () => {
		expect(bind({ recentLog: "5", waiting: { question: 1, task: "3" } })).toEqual({ rule: "answer", task: "3", question: 1 });
	});

	it("rule 4: the one waiting question gets the message", () => {
		expect(bind({ waiting: { question: 1, task: "3" } })).toEqual({ rule: "answer", task: "3", question: 1 });
	});

	it("rule 6: anything else is read", () => {
		expect(bind({})).toEqual({ rule: "read" });
		expect(bind({ replyTasks: [] })).toEqual({ rule: "read" });
	});
});
