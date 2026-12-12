# ADR 19: The nightly job

**Status:** accepted, 2026-12-12
**From:** architecture, section 14

## Context

- The service should improve from your feedback and its own errors, without pinging you at night and without changing anything you didn't approve.

## Decision

- You start the nightly run with `/night`, or it starts at 03:00. It has the Mac to itself.
- The clock never stops it. At 07:00 you get its status, and you choose to continue or stop it.
- Nothing pings you at night. Everything waiting for your answer is listed in the morning report.
- It analyzes the day's tasks one trace at a time, records findings without stopping, and groups them into problems, each improved by one loop.
- Proposals include bug fixes from the app log and new workflows for repeated requests. Memory changes are small edits.
- Replays try up to 3 versions of a fix and propose the best.
- Every change needs your approval or denial, with an optional comment.
- It uses only the local model. Anything that would use Claude is saved as a Claude replay, with its estimate, for you to approve.
- After a crash it goes on from its checkpoint, analyzes the crash first, and skips a trace that crashes it twice.
- You can stop it at any time, with `/night stop` or [Stop].

## Consequences

- Milestone 1 records everything a replay needs: versioned memory, manifests with versions, tool outputs, and every side effect behind one interface a replay can swap.
- Replays cost time at night. Claude replays run only when you approve them.
