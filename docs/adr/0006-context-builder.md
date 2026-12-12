# ADR 6: Context: one builder, with the usual compaction first

**Status:** accepted, 2026-12-12
**From:** architecture, section 5; research, section 1

## Context

- How to build the right context for each task is research question 2.
- Small models lose accuracy as the context grows.
- The service must not depend on an experiment working.

## Decision

- Code builds each task's context from labelled memory, not a model. So building it needs no large context window.
- One builder serves every moment of a task: a step's start, its resume, its compaction point, and each request to a model.
- Milestone 1 uses the start and the resume. Inside the task, sessions compact as usual; the local model's sessions compact early, at about 12k tokens.
- The other two moments are wired through pi's `session_before_compact` and `context` events, behind a setting that stays off, and tested with the fake model.
- Ranked memory, digests and rebuilding before every request are strategies of the same builder, measured against this baseline.
- A waiting task is a record, not an open session.
- Every built context is logged as a manifest: the IDs, versions, labels and token counts of its items.

## Consequences

- Turning the experiment on later is a change of config per workflow, not a redesign.
- With versioned memory and manifests, any past context can be rebuilt exactly, which the replays need.
- Compaction by a small model may drop details. The manifests show it.
