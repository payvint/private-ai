/**
 * The one import of Claude Code's SDK in the service (architecture, section 8). It adapts the SDK's query to the shape the
 * Claude step uses. Nothing else imports the SDK, so the tests never reach it.
 */
import { type Options, query } from "@anthropic-ai/claude-agent-sdk";
import type { QueryFn, SdkMessage } from "./claude.ts";

export const sdkQuery: QueryFn = ({ prompt, options }) =>
	query({ prompt, options: options as unknown as Options }) as unknown as AsyncIterable<SdkMessage>;
