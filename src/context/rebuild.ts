/**
 * Rebuilds the items of a past context from its manifest (architecture, section 14). Each part's text is read from the store by
 * its version, so the items are the same, byte for byte, even after the text in code has changed.
 */
import type { DatabaseSync } from "node:sqlite";
import { textOf } from "../store/context-texts.ts";
import type { Item } from "../models/types.ts";
import { itemOf, type Manifest } from "./builder.ts";

/** The items a manifest's context was sent with. Throws when the text of a part was never saved. */
export function rebuild(db: DatabaseSync, manifest: Manifest): Item[] {
	return manifest.parts.map((part) => {
		const text = textOf(db, part.version);
		if (text === undefined) throw new Error(`The text of the part ${part.name} (version ${part.version}) was never saved`);
		return itemOf(part.name, part.label, text);
	});
}
