import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type BuildInput, buildContext } from "../../src/context/builder.ts";
import { rebuild } from "../../src/context/rebuild.ts";
import { openDatabase } from "../../src/store/database.ts";
import { saveTexts, textOf } from "../../src/store/context-texts.ts";
import { scratchFolder } from "../helpers.ts";

const AT = "2026-12-16T09:00:00Z";
const base: BuildInput = {
	moment: "start",
	rules: "You read one message.",
	tools: "No tools.",
	needs: "Heart-rate zones: 2 and 3.",
	lessons: [{ id: "lesson-1", version: 2, label: "public", body: "Ask once when unsure." }],
	message: "70.2 kg today",
	goal: "Return the parts of the message.",
};

/** Builds a context and saves its part texts, as the gateway does. */
function buildAndSave(db: DatabaseSync, input: BuildInput) {
	const built = buildContext(input);
	saveTexts(db, built.texts, AT);
	return built;
}

describe("rebuilding a context from its manifest", () => {
	let scratch: ReturnType<typeof scratchFolder>;
	let db: DatabaseSync;
	beforeEach(() => {
		scratch = scratchFolder("private-ai-rebuild-");
		db = openDatabase(join(scratch.path, "private-ai.db"));
	});
	afterEach(() => {
		db.close();
		scratch.remove();
	});

	it("gives the same items, byte for byte, as the original build", () => {
		const built = buildAndSave(db, base);
		expect(JSON.stringify(rebuild(db, built.manifest))).toBe(JSON.stringify(built.items));
	});

	it("rebuilds the first rules text after the code's text has changed", () => {
		const first = buildAndSave(db, base);
		const second = buildAndSave(db, { ...base, rules: "You read one message, in a new way." });
		expect(second.items[0]?.text).toBe("You read one message, in a new way.");
		expect(JSON.stringify(rebuild(db, first.manifest))).toBe(JSON.stringify(first.items));
	});

	it("rebuilds a context built with an older lesson version with that version's text", () => {
		const older = buildAndSave(db, base);
		buildAndSave(db, { ...base, lessons: [{ id: "lesson-1", version: 3, label: "public", body: "Ask twice when unsure." }] });
		const items = rebuild(db, older.manifest);
		expect(items.map((item) => item.text)).toContain("Ask once when unsure.");
		expect(JSON.stringify(items)).toBe(JSON.stringify(older.items));
	});

	it("throws when the text of a part was never saved", () => {
		const built = buildContext(base);
		expect(() => rebuild(db, built.manifest)).toThrow(/was never saved/);
	});

	it("keeps a text once: saving it again changes nothing", () => {
		const built = buildAndSave(db, base);
		saveTexts(db, built.texts, "2026-12-17T09:00:00Z");
		const version = built.manifest.parts[0]?.version ?? "";
		expect(textOf(db, version)).toBe("You read one message.");
		expect(db.prepare("SELECT first_at FROM context_texts WHERE hash = ?").get(version)).toEqual({ first_at: AT });
	});
});
