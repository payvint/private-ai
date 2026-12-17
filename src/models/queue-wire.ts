/**
 * The production lanes and local queue (ticket 07), built from config.json. The gateway's steps and the outside callers
 * share one local lane, so an answer you wait for is never behind a dev-copy run that started earlier in the same class.
 */
import { CONFIG, paths } from "../config.ts";
import type { Klass, Lane } from "../core/classes.ts";
import { Lanes } from "../core/lanes.ts";
import type { GatewayOptions, LaneRunner } from "./gateway.ts";
import { type RunningQueue, startLocalQueue } from "./local-queue.ts";

/** One local step at a time; the Claude lane runs as many steps as config.json allows (one to start). */
export function productionLanes(now?: () => number, onStart?: (owner: string) => void): Lanes {
	return new Lanes({ local: 1, claude: CONFIG.queue.claudeConcurrency }, now, onStart);
}

/** Starts the localhost queue in front of ollama, on the lanes the gateway also uses. */
export function startProductionQueue(lanes: Lanes): Promise<RunningQueue> {
	return startLocalQueue({ lanes, upstream: paths().ollamaUrl, port: CONFIG.network.localQueuePort });
}

/** The gateway's steps wait in the lanes: a local step in the local lane, a Claude step in the Claude lane. */
export function gatewayInLanes(options: GatewayOptions, lanes: Lanes): GatewayOptions & { inLane: LaneRunner } {
	const inLane: LaneRunner = <T>(lane: Lane, klass: Klass, work: () => Promise<T>, nightly: boolean, owner?: string) =>
		lanes.run(lane, klass, work, nightly, owner);
	return { ...options, inLane };
}
