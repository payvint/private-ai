# ADR 15: The queue: two lanes, and one local queue for the Mac

**Status:** accepted, 2026-12-12
**From:** architecture, section 4 (The queue: two lanes)

## Context

- Memory is tight on 32 GB, and pi does not document running several sessions in one process.
- Claude steps wait on the network, not on the Mac.
- You have one local model, and several things on the Mac use it. ollama serves requests in the order they come, with no priorities.

## Decision

- Two lanes. Local model steps run one at a time. Claude steps run as many at once as a setting allows, one to start.
- In each lane: your messages and answers first, then scheduled jobs, then background work, then coding. Oldest first within each.
- A running step is never interrupted. A long task goes back into its lane between steps.
- The nightly run has the Mac to itself. A message that waits for it gets one note.
- One local queue serves the whole Mac, on localhost, as an endpoint that speaks ollama's API: the service, the nightly run, the evaluation runner and Claude Code's dev copy all wait in it. It only orders and forwards; each caller keeps its own log.

## Consequences

- A quick message doesn't wait for all of a long task.
- The local queue lives in the service. While the service restarts, other callers wait a few seconds and retry.
- Tests use a fake model, so the checks and deploys never wait for the queue.
