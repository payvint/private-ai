# ADR 10: One model gateway, failing closed

**Status:** accepted, 2026-12-12
**From:** architecture, sections 3 (Components), 7 (The gateway) and 9

## Context

- Every way out of the Mac must be checked, and every model call must be logged to be measured and replayed.

## Decision

- One model gateway is the only path to any model: ollama, directly or in a pi session, Claude through Claude Code's SDK, and Laya.
- It refuses any content not labelled public, for Claude steps and for the outbox alike. When in doubt, it refuses.
- It keeps the caps, switches to local mode, and writes the call log: every request and response, with its manifest, labels, tokens, cost and the gateway's decision.
- The raw request to Claude is logged too, through a local logging proxy that never logs the login header.
- The public writer, which writes status and approved coding tasks to the outbox, uses the same label check.

## Consequences

- A missing label means a refusal, not a leak.
- The call log holds private content, so it lives in the private database, with mode 0600.
- The gateway also serves the one local queue on localhost (ADR 15).
