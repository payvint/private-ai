# The context builder for every moment, and the compaction settings

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 24
**Slice:** 5 · **About:** 0.5 days · **Mac:** no (spike check 6 covered pi's events)
**Docs:** architecture section 5; research section 1; ADR 6

## Why

Research question 2. Milestone 1 builds the start and the resume, and wires the other two moments behind a setting, so the experiment after the milestone is a change of config, not a redesign.

## What

- Grow ticket 12's builder into the one builder of section 5. It takes the task's state and a moment (start, resume, compaction, each request), and returns the context to send, with its manifest.
- **Parts:** rules, tools, what the workflow needs, lessons, the task brief, recent turns, tool outputs and the goal. Each part picks and orders its items within its share of the budget.
- **Strategies,** per moment and per workflow, in config. Milestone 1 turns on the start and the resume.
- **The other two moments** are wired through pi's `session_before_compact` and `context` events, behind a setting that stays off, and tested with the fake model.
- **Local sessions through pi:** the gateway's pi session client, with the per-model setting that makes local sessions compact at about 12k tokens.
- The budgets of section 5, in config.
- The tools `search_memory` (lessons, facts and past tasks) and `read_output` (a stored tool output) for local sessions.
- A Claude step's context takes only public items; the gateway checks again.

## Done when

- Tests with the fake model:
  - each moment builds from the task's state;
  - a strategy switches by config;
  - with the setting on, the compaction and each-request moments replace what the fake session sends;
  - from its manifest, a past context is rebuilt exactly.
