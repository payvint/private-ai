# The two lanes, and the one local queue for the Mac

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 04, 06
**Slice:** 0 · **About:** 0.25 days · **Mac:** no (tried on the Mac in ticket 10)
**Docs:** architecture section 4 (The queue: two lanes); ADR 15

## Why

You have one local model, so everything on the Mac that uses it waits in one queue, in the right order.

## What

- In the gateway, two lanes:
  - the local lane: one step at a time;
  - the Claude lane: as many steps at once as a setting allows, one to start.
- **Order in each lane:** your messages and answers, then scheduled jobs, then background work, then coding. Oldest first within each.
- **The nightly run's exclusive mode:** while it's on, both lanes serve only the nightly run.
- A running step is never interrupted. A step that runs a session holds the local lane until the session ends. A task goes back into its lane between steps.
- **The local queue on localhost:** an endpoint that speaks ollama's API for the calls we use, and forwards them to ollama in queue order.
  - Callers from outside the service (the dev copy, the evaluation runner, your real-model runs) say their class in a header. A caller that doesn't is coding, the last class.
  - It only orders and forwards. Each caller keeps its own log, so the dev copy's synthetic calls stay out of your call log.
  - A client for outside callers retries for a while when the service is down or restarting.
- Laya stays outside the queue.

## Done when

- Tests with a fake ollama: the order by class and age; the exclusive mode; no interruption; a session holding the lane; outside callers through the localhost endpoint; retries while the service restarts.
