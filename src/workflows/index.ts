/**
 * The workflows the task runtime runs (architecture, section 11). The host builds them once the database is open: their kinds
 * go to the runtime, and `take` is what the intake calls for each message.
 */
import type { DatabaseSync } from "node:sqlite";
import type { AppLog } from "../log/app-log.ts";
import type { Kind, Runtime } from "../core/runtime/types.ts";
import type { GatewayOptions, LaneRunner } from "../models/gateway.ts";
import type { Inbound } from "../intake/take.ts";
import { take } from "../intake/take.ts";
import type { Ports, WorkflowDeps } from "./deps.ts";
import { partKind } from "./part.ts";
import { readingKind } from "./reading.ts";

export interface Workflows {
	kinds: readonly Kind[];
	take(message: Inbound): Promise<void>;
}

/** What the host gives the workflows: the database, the log, the clock, the reply port, and the runtime, read on use. */
export interface WorkflowHost {
	db: DatabaseSync;
	log: AppLog;
	now: () => Date;
	ports: Ports;
	runtime: () => Runtime;
	/** Runs a model step in its lane, so the lanes decide when it starts. Undefined runs it at once (tests). */
	inLane?: LaneRunner;
}

/** Builds the workflows over a host, with the gateway the given function returns. */
export function workflowsOf(host: WorkflowHost, gateway: () => GatewayOptions): Workflows {
	const deps: WorkflowDeps = { db: host.db, gateway, now: host.now, ports: host.ports, runtime: host.runtime };
	const reading = readingKind(deps);
	return {
		kinds: [reading, partKind(deps)],
		take: (message) => take(deps, reading, message),
	};
}

/** No workflows: the host runs with no task kinds and takes no messages. */
export function noWorkflows(): Workflows {
	return { kinds: [], take: async () => undefined };
}
