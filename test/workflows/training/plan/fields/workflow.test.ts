import { afterEach, describe, expect, it } from "vitest";
import { CONFIG } from "../../../../../src/config.ts";
import { briefFields } from "../../../../../src/store/brief-fields.ts";
import { fieldQuestion } from "../../../../../src/workflows/training/plan/fields/set.ts";
import { harness, type Harness, waitFor } from "../../../harness.ts";

const TEXTS = CONFIG.training.brief.texts;
const FIELDS = Object.keys(CONFIG.training.brief.fields);
const APPROVE = TEXTS.fieldsApprove;
const CHANGE = TEXTS.fieldsChange;
const YES = CONFIG.weight.yesLabel;
const NO = CONFIG.weight.noLabel;

let h: Harness | undefined;

afterEach(async () => {
	await h?.close();
	h = undefined;
});

/** The number of questions the chat has not answered yet. */
const open = (): number => Number(h?.db.prepare("SELECT count(*) AS n FROM questions WHERE answered_at IS NULL").get()?.n);

/** The text of the last reply or question sent. */
const last = (): string => h?.sent.at(-1)?.text ?? "";

/** Waits until the chat has a question to send, or a reply, then sends the question as the sweep does. */
async function settle(before: number): Promise<void> {
	await waitFor(() => open() === 1 || (h?.sent.length ?? 0) > before);
	await h?.sweep();
}

/** Sends /profile fields and waits for its question. */
async function profileFields(messageId: number): Promise<void> {
	const before = h?.sent.length ?? 0;
	await h?.workflows.take(h.message(messageId, "/profile fields", { command: "profile" }));
	await settle(before);
}

/** Answers the open question with the words, and waits for the next question or reply. */
async function answer(text: string): Promise<void> {
	const before = h?.sent.length ?? 0;
	const question = h?.db.prepare("SELECT id, task_id FROM questions WHERE answered_at IS NULL ORDER BY id DESC LIMIT 1").get();
	await h?.runtime().answer(Number(question?.task_id), Number(question?.id), text);
	await settle(before);
}

/** The words of a list of fields: each field's description, in config's order, or the word for none. */
const wordsOf = (names: string[]): string => (names.length === 0 ? TEXTS.fieldsNone : names.map((name) => CONFIG.training.brief.fields[name as keyof typeof CONFIG.training.brief.fields].description).join(", "));

/** The line the reply shows for a list of fields. */
const lineOf = (names: string[]): string => TEXTS.fieldsLine.replace("{fields}", wordsOf(names));

describe("/profile fields: the fields Claude may see, approved in the chat (ticket 19)", () => {
	it("shows every field with its words, and nothing is stored until you answer", async () => {
		h = await harness([]);
		await profileFields(10);
		expect(last()).toBe(lineOf(FIELDS));
		expect(briefFields(h.db)).toBeUndefined();
	});

	it("Approve stores every field as allowed, and says what Claude will see", async () => {
		h = await harness([]);
		await profileFields(10);
		await answer(APPROVE);
		expect(briefFields(h.db)).toEqual(FIELDS);
		expect(last()).toBe(lineOf(FIELDS));
		expect(h.reactions.at(-1)?.emoji).toBe(CONFIG.telegram.reactions.success);
	});

	it("Change asks each field in order, and stores the ones you say yes to", async () => {
		h = await harness([]);
		await profileFields(10);
		await answer(CHANGE);
		const asked: string[] = [];
		for (const [index, name] of FIELDS.entries()) {
			asked.push(last());
			expect(last()).toBe(fieldQuestion(name));
			await answer(index === 0 ? YES : NO);
		}
		expect(asked).toHaveLength(FIELDS.length);
		expect(briefFields(h.db)).toEqual([FIELDS[0]]);
		expect(last()).toBe(lineOf([FIELDS[0] as string]));
	});

	it("a comment is read by the local model, which turns fields off, and the question then shows the rest", async () => {
		h = await harness([{ on: [], off: ["trend", "paces"] }]);
		await profileFields(10);
		await answer("no paces or trend");
		const rest = FIELDS.filter((name) => name !== "trend" && name !== "paces");
		expect(last()).toBe(lineOf(rest));
		await answer(APPROVE);
		expect(briefFields(h.db)).toEqual(rest);
	});

	it("the second comment gets no question: nothing changes, and the reply says so", async () => {
		h = await harness([{ on: [], off: ["trend"] }]);
		await profileFields(10);
		await answer("first comment");
		expect(last()).toBe(lineOf(FIELDS.filter((name) => name !== "trend")));
		await answer("second comment");
		expect(last()).toBe(TEXTS.fieldsNothing);
		expect(briefFields(h.db)).toBeUndefined();
		expect(open()).toBe(0);
	});

	it("a comment the model gives no reading for changes nothing, and says so", async () => {
		h = await harness([]);
		await profileFields(10);
		await answer("some words");
		expect(last()).toBe(TEXTS.fieldsUnread);
		expect(briefFields(h.db)).toBeUndefined();
	});

	it("the question after a comment shows Approve and Change as its buttons", async () => {
		h = await harness([{ on: [], off: ["trend"] }]);
		await profileFields(10);
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(APPROVE);
		expect(JSON.stringify(h.sent[0]?.markup)).toContain(CHANGE);
		await answer("drop trend");
		expect(JSON.stringify(h.sent.at(-1)?.markup)).toContain(APPROVE);
		expect(JSON.stringify(h.sent.at(-1)?.markup)).toContain(CHANGE);
	});

	it("a comment starts from the setting you have, not from every field", async () => {
		h = await harness([{ on: ["paces"], off: [] }]);
		await profileFields(10);
		await answer(CHANGE);
		for (const name of FIELDS) await answer(name === "goal" || name === "trend" ? YES : NO);
		expect(briefFields(h.db)).toEqual(["goal", "trend"]);
		await profileFields(11);
		await answer("add my paces");
		expect(last()).toBe(lineOf(["goal", "paces", "trend"]));
	});

	it("a reading that names a field outside the list changes nothing", async () => {
		h = await harness([{ on: ["heart rate"], off: [] }]);
		await profileFields(10);
		await answer("add my heart rate");
		expect(last()).toBe(TEXTS.fieldsUnread);
		expect(briefFields(h.db)).toBeUndefined();
	});
});

describe("/profile shows Claude's fields beside the goal", () => {
	it("before an answer it says the fields are not answered yet", async () => {
		h = await harness([]);
		const before = h.sent.length;
		await h.workflows.take(h.message(10, "/profile", { command: "profile" }));
		await waitFor(() => h?.sent.length !== undefined && h.sent.length > before);
		expect(last()).toContain(TEXTS.fieldsUnanswered);
	});

	it("after an approval it shows the setting", async () => {
		h = await harness([]);
		await profileFields(10);
		await answer(APPROVE);
		const before = h.sent.length;
		await h.workflows.take(h.message(11, "/profile", { command: "profile" }));
		await waitFor(() => h?.sent.length !== undefined && h.sent.length > before);
		expect(last()).toContain(TEXTS.fieldsStatus.replace("{fields}", wordsOf(FIELDS)));
	});
});
