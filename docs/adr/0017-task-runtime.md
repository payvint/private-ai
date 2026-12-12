# ADR 17: The task runtime: pi-durable, behind our interface

**Status:** accepted, 2026-12-12
**From:** architecture, section 3 (Task runtime); research, section 5

## Context

- Tasks must survive crashes and restarts, sleep until a time or your answer, and refuse a second press of the same button.
- A first runner of our own would skip the hard parts: tasks waiting across a deploy, crash loops, duplicate answers, aborts that clean up.

## Decision

- Each task is a pi-durable task (`@earendil-works/pi-durable`), a state machine whose phases are our steps, in its own SQLite file, `~/PrivateAI/data/tasks.db`.
- Workflows see only our interface, `src/core/runtime`. Only its adapter imports pi-durable.
- pi-durable is pinned with pi, and shares its version number.
- It was chosen after a detailed review, over the earlier choice of our own runner: it is pi's own, from pi's maintainers, MIT, and released with pi, so it adds no new party to the process that holds your data.
- If the spike's check fails, or it later stops fitting, our own runner replaces it behind the same interface.

## Consequences

- It is experimental: 9 of its 18 releases since 1.0 broke something, and its storage migrations can't be rolled back. So our interface's tests run on every update, and each deploy copies the task file first.
- It adds about 23 MB of packages, of which we use a small part.
- We still write the queue, the job list and the notes while you wait.
