/**
 * The workflows the task runtime runs (architecture, section 11). The host builds them once the database is open: their kinds
 * go to the runtime, and `take` is what the intake calls for each message. The weight and the trend are fixed plans, run by one
 * runner (ticket 40); the reading is the intake, and starts them.
 */
import type { DatabaseSync } from "node:sqlite";
import type { LiveTask, Kind, Runtime } from "../core/runtime/types.ts";
import { planKind, positionOf, type StepPosition } from "../core/plan-runner.ts";
import type { Plan } from "../core/plan.ts";
import { configuredZone } from "../core/day.ts";
import { catalogOf } from "../ops/catalog.ts";
import type { AppLog } from "../log/app-log.ts";
import type { GatewayOptions, LaneRunner } from "../models/gateway.ts";
import type { Inbound } from "../intake/take.ts";
import { take } from "../intake/take.ts";
import { labelOf } from "./deps.ts";
import { weightPlan } from "../plans/weight.ts";
import { weightReaderPlan } from "../plans/weight-reader.ts";
import { foodPlan } from "../plans/food.ts";
import { trendPlan } from "../plans/trend.ts";
import type { Kinds, Ports, WorkflowDeps } from "./deps.ts";
import { effectsFor } from "./effects.ts";
import { readingKind } from "./reading.ts";

export interface Workflows {
	kinds: readonly Kind[];
	take(message: Inbound): Promise<void>;
	/** The step of a live task that belongs to a fixed plan, for its working note. Undefined for any other task. */
	stepOf?(task: LiveTask): StepPosition | undefined;
}

/** What the host gives the workflows: the database, the log, the clock, the reply port, and the runtime, read on use. */
export interface WorkflowHost {
	db: DatabaseSync;
	log: AppLog;
	now: () => Date;
	ports: Ports;
	runtime: () => Runtime;
	/** The zone a local day is counted in. Undefined reads config.json ("" there means the Mac's zone). */
	zone?: string;
	/** The food list, opened read-only when the host has it (ticket 16). */
	nutrition?: () => DatabaseSync | undefined;
	/** Runs a model step in its lane, so the lanes decide when it starts. Undefined runs it at once (tests). */
	inLane?: LaneRunner;
}

/** The fixed plans by the label they run as, such as "weight@2". */
const PLANS: Readonly<Record<string, Plan>> = { "weight@1": weightPlan, "weight@2": weightReaderPlan, "trend@2": trendPlan, "food@1": foodPlan };

/**
 * The retired amendment (ticket 43, replaced by weight@2 in ticket 50). A task of it stored before the change would be resumed by name,
 * so the kind stays registered: it ends at once, and nothing is written.
 */
const RETIRED_AMEND: Kind = { name: "weight-amend", version: 1, first: "end", phases: { end: async () => ({ move: "finish", result: "retired" }) } };

/** Builds the workflows over a host, with the gateway the given function returns. */
export function workflowsOf(host: WorkflowHost, gateway: () => GatewayOptions): Workflows {
	const deps: WorkflowDeps = {
		db: host.db,
		log: host.log,
		gateway,
		now: host.now,
		ports: host.ports,
		runtime: host.runtime,
		zone: host.zone ?? configuredZone(),
		nutrition: host.nutrition,
	};
	// The amend ops start a reading, which is built below from the trend and weight kinds: they read it on use.
	let reading: Kind | undefined;
	let reader: Kind | undefined;
	let food: Kind | undefined;
	const catalog = catalogOf(
		deps,
		() => {
			if (reading === undefined) throw new Error("the reading kind is not built yet");
			return reading;
		},
		() => {
			if (reader === undefined) throw new Error("the reader kind is not built yet");
			return reader;
		},
		() => {
			if (food === undefined) throw new Error("the food kind is not built yet");
			return food;
		},
	);
	const steps = { db: deps.db, now: deps.now, effectsFor: (task: number, step: string) => effectsFor(deps, task, step) };
	const trend = planKind("trend", 2, trendPlan, catalog, steps);
	const weight = planKind("weight", 1, weightPlan, catalog, steps);
	reader = planKind("weight", 2, weightReaderPlan, catalog, steps);
	food = planKind("food", 1, foodPlan, catalog, steps);
	reading = readingKind(deps, { trend, reader, food });
	const amends: Record<string, Kind> = { [labelOf(weight)]: reader, [labelOf(reader)]: reader, "weight-amend@1": reader, "food@1": food };
	const kinds: Kinds = { reading, trend, reader, food, amends };
	return {
		kinds: [reading, trend, weight, reader, food, RETIRED_AMEND],
		take: (message) => take(deps, kinds, message),
		stepOf: (task) => {
			const plan = PLANS[task.kind];
			return plan === undefined ? undefined : positionOf(plan, catalog, task.step);
		},
	};
}

/** No workflows: the host runs with no task kinds and takes no messages. */
export function noWorkflows(): Workflows {
	return { kinds: [], take: async () => undefined, stepOf: () => undefined };
}
