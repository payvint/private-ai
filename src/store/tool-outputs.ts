import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Label } from "./types.ts";

/** Saves a tool's output with its SHA-256 digest and its label. Returns the row's id and the digest. */
export function saveToolOutput(
	db: DatabaseSync,
	entry: { task: string; step: string; label: Label; body: string; at: string },
): { id: number; digest: string } {
	const digest = createHash("sha256").update(entry.body).digest("hex");
	const result = db
		.prepare("INSERT INTO tool_outputs (task_id, step, label, digest, body, saved_at) VALUES (?, ?, ?, ?, ?, ?)")
		.run(entry.task, entry.step, entry.label, digest, entry.body, entry.at);
	return { id: Number(result.lastInsertRowid), digest };
}
