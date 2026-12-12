# ADR 18: Scheduled jobs inside the service

**Status:** accepted, 2026-12-12
**From:** architecture, section 13

## Context

- The service runs all the time, and jobs should use the same queue, placement, log and replies as your messages.

## Decision

- A small scheduler inside the service runs each job as a task with a fixed plan.
- Each job waits for its time as a sleeping pi-durable task, starts its run, then sleeps until the next time.
- Jobs live in config: a name, a time and a workflow.
- A run missed while the Mac slept happens once, at the next wake. The nightly run is the exception: after 07:00 it waits for the next night or your `/night`.

## Consequences

- No launchd entry per job.
- Milestone 1 has one job, the nightly job. More automations are new jobs.
