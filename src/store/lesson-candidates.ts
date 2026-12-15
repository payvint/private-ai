/**
 * Lesson candidates (architecture, sections 4 and 14): what a workflow suggests learning, kept for the nightly run to judge.
 * Nothing here becomes a lesson by itself.
 */
import type { DatabaseSync } from "node:sqlite";

export function recordLessonCandidate(db: DatabaseSync, lesson: { task: string; workflow: string; body: string; at: string }): void {
	db.prepare("INSERT INTO lesson_candidates (task_id, workflow, body, at) VALUES (?, ?, ?, ?)").run(
		lesson.task,
		lesson.workflow,
		lesson.body,
		lesson.at,
	);
}
