/**
 * The workflows the task runtime runs (architecture, section 11). The host builds them once the database is open: their kinds
 * go to the runtime, and `take` is what the intake calls for each message. Each workflow declares its plans, ops, commands, parts and
 * amendments in its own folder, and the list of them (src/workflows/index.ts) is read here; the reading is the intake, and starts them.
 */
import type { DatabaseSync } from "node:sqlite";
import type { LiveTask, Kind, Runtime } from "../../core/runtime/types.ts";
import { planKind, positionOf, type StepPosition } from "../../core/plan-runner.ts";
import type { Plan } from "../../core/plan.ts";
import { configuredZone } from "../../core/day.ts";
import { catalogOf } from "./catalog.ts";
import type { AppLog } from "../../log/app-log.ts";
import type { GatewayOptions, LaneRunner } from "../../models/gateway.ts";
import type { Inbound } from "../../intake/take.ts";
import { take } from "../../intake/take.ts";
import { labelOf } from "./deps.ts";
import type { Ports, WorkflowDeps } from "./deps.ts";
import { effectsFor } from "./effects.ts";
import { readingKind } from "../../intake/router/reading.ts";
import { WORKFLOWS } from "../index.ts";
import type { Registry, WorkflowModule } from "./module.ts";
import { amendsOf, checkLabels, commandsOf, lookupOf, partsOf } from "./registry.ts";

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

/**
 * Builds the workflows of the list over a host, with the gateway the given function returns. A list that two workflows contradict
 * (two kinds with one label, two commands with one name, two ops with one name, an amendment to no kind, a part the reading keeps)
 * throws here.
 */
export function workflowsOf(host: WorkflowHost, gateway: () => GatewayOptions, modules: readonly WorkflowModule[] = WORKFLOWS): Workflows {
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
	checkLabels(modules);
	const commands = commandsOf(modules);
	const parts = partsOf(modules);
	// The ops and the reading start kinds that are built after them: they read them by label on use, from this map.
	const built = new Map<string, Kind>();
	const kindOf = lookupOf(built);
	const catalog = catalogOf(deps, kindOf, modules);
	const steps = { db: deps.db, now: deps.now, effectsFor: (task: number, step: string) => effectsFor(deps, task, step) };
	const plans = new Map<string, Plan>();
	const reading = readingKind(deps, { parts, kindOf });
	const planKinds = modules.flatMap((module) =>
		module.plans.map((entry) => {
			plans.set(`${entry.name}@${entry.version}`, entry.plan);
			return planKind(entry.name, entry.version, entry.plan, catalog, steps);
		}),
	);
	const kinds = [reading, ...planKinds, ...modules.flatMap((module) => module.retired ?? [])];
	for (const kind of kinds) built.set(labelOf(kind), kind);
	const registry: Registry = { reading, kindOf, commands, parts, amends: amendsOf(modules, built) };
	return {
		kinds,
		take: (message) => take(deps, registry, message),
		stepOf: (task) => {
			const plan = plans.get(task.kind);
			return plan === undefined ? undefined : positionOf(plan, catalog, task.step);
		},
	};
}

/** No workflows: the host runs with no task kinds and takes no messages. */
export function noWorkflows(): Workflows {
	return { kinds: [], take: async () => undefined, stepOf: () => undefined };
}
