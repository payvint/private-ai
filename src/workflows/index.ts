/**
 * The workflows the task runtime runs (architecture, section 11). The host builds them once the database is open: their kinds
 * go to the runtime, and `take` is what the intake calls for each message. The weight and the trend are fixed plans, run by one
 * runner (ticket 40); the reading is the intake, and starts them.
 */
import type { DatabaseSync } from "node:sqlite";
import type { LiveTask, Kind, Runtime } from "../core/runtime/types.ts";
import { planKind, positionOfKind, type StepPosition } from "../core/plan-runner.ts";
import type { Plan } from "../core/plan.ts";
import { configuredZone } from "../core/day.ts";
import { catalogOf } from "../ops/catalog.ts";
import type { AppLog } from "../log/app-log.ts";
import type { GatewayOptions, LaneRunner } from "../models/gateway.ts";
import type { Inbound } from "../intake/take.ts";
import { take } from "../intake/take.ts";
import { labelOf } from "./deps.ts";
import { weightPlan } from "../plans/weight.ts";
import { weightAmendPlan } from "../plans/weight-amend.ts";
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
	/** Runs a model step in its lane, so the lanes decide when it starts. Undefined runs it at once (tests). */
	inLane?: LaneRunner;
}

/** The fixed plans by the kind name they run as. */
const PLANS: Readonly<Record<string, Plan>> = { weight: weightPlan, "weight-amend": weightAmendPlan, trend: trendPlan };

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
	};
	// The amend ops start a reading, which is built below from the trend and weight kinds: they read it on use.
	let reading: Kind | undefined;
	const catalog = catalogOf(deps, () => {
		if (reading === undefined) throw new Error("the reading kind is not built yet");
		return reading;
	});
	const steps = { db: deps.db, now: deps.now, effectsFor: (task: number, step: string) => effectsFor(deps, task, step) };
	const trend = planKind("trend", 2, trendPlan, catalog, steps);
	const weight = planKind("weight", 1, weightPlan, catalog, steps);
	const weightAmend = planKind("weight-amend", 1, weightAmendPlan, catalog, steps);
	reading = readingKind(deps, { trend, weight });
	const amends: Record<string, Kind> = { [labelOf(weight)]: weightAmend, [labelOf(weightAmend)]: weightAmend };
	const kinds: Kinds = { reading, trend, weight, amends };
	return {
		kinds: [reading, trend, weight, weightAmend],
		take: (message) => take(deps, kinds, message),
		stepOf: (task) => positionOfKind(PLANS, catalog, task.kind, task.step),
	};
}

/** No workflows: the host runs with no task kinds and takes no messages. */
export function noWorkflows(): Workflows {
	return { kinds: [], take: async () => undefined, stepOf: () => undefined };
}
