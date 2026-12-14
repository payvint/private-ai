/**
 * The classes of work, in the order they start in a lane (architecture, section 4; ADR 15): your messages and answers,
 * then scheduled jobs, background work and coding. The nightly run is not a class: it is a flag on a job, so an outside
 * caller's header cannot name it.
 */
export const CLASSES = ["answer", "scheduled", "background", "coding"] as const;
export type Klass = (typeof CLASSES)[number];

/** The two lanes: the local one (one step at a time) and the Claude one. */
export type Lane = "local" | "claude";
