import type { DatabaseSync } from "node:sqlite";

/** One model call. Optional fields are stored as NULL, and a local call has no cost. */
export interface CallRecord {
	task?: string;
	step?: string;
	side: "mac" | "claude";
	mode: "claude" | "local";
	provider: string;
	model: string;
	effort?: string;
	/** The exact request as sent, or as the local payload. */
	request: unknown;
	/** Every message the SDK streamed back, for a Claude step. */
	response?: unknown;
	tokens?: { input?: number; output?: number; cache?: number };
	cost: number;
	/** Your plan's usage after the call, for Claude. */
	planUsage?: unknown;
	startedAt: string;
	endedAt: string;
	manifest?: unknown;
	labels?: readonly string[];
	gatewayDecision: string;
}

/** Writes one record for a model call. Returns its id. The database refuses an unknown side or mode. */
export function recordCall(db: DatabaseSync, call: CallRecord): number {
	const result = db
		.prepare(
			`INSERT INTO calls (task_id, step, side, mode, provider, model, effort, request, response,
         input_tokens, output_tokens, cache_tokens, cost, plan_usage, started_at, ended_at,
         manifest, labels, gateway_decision)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.run(
			call.task ?? null,
			call.step ?? null,
			call.side,
			call.mode,
			call.provider,
			call.model,
			call.effort ?? null,
			JSON.stringify(call.request ?? null),
			asJson(call.response),
			call.tokens?.input ?? null,
			call.tokens?.output ?? null,
			call.tokens?.cache ?? null,
			call.cost,
			asJson(call.planUsage),
			call.startedAt,
			call.endedAt,
			asJson(call.manifest),
			asJson(call.labels),
			call.gatewayDecision,
		);
	return Number(result.lastInsertRowid);
}

function asJson(value: unknown): string | null {
	return value === undefined ? null : JSON.stringify(value);
}
