# The scheduler, `/jobs` and `/feedback`

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 26
**Slice:** 6 · **About:** 0.5 days · **Mac:** no
**Docs:** architecture sections 11 (Feedback) and 13; ADR 18

## Why

The nightly run is the first job, and your feedback is what it learns from.

## What

- `src/jobs/`: jobs live in config, each with a name, a time and a workflow. Each job waits for its time as a sleeping task, starts its run, and sleeps until the next time.
- A time missed while the Mac was asleep or off runs once when the service wakes. The nightly run has its own rule (ticket 28).
- `/jobs` lists the jobs with their last and next runs, and `/jobs run <name>` runs one now.
- `/feedback <text>`, or any message read as feedback, is stored with the call log of the task it points to: the task you replied to, or else the last one. The reply is "Noted".

## Done when

- Tests with a fake clock: a job runs on time; a missed time runs once; `/jobs run` runs one now.
- Tests: feedback is linked to the task you replied to, and otherwise to the last one.
