# ADR 11: Model choice from a table, with caps

**Status:** accepted, 2026-12-12
**From:** architecture, sections 8 (Starting model table), 12 (The coding table) and 16

## Context

- Each step should use no more model than it needs.
- The old repo's best chat model was its worst planner, and tests that named a real model blocked everything.

## Decision

- Model and effort come from a table in config, with a default and a cap for each kind of step. It is tuned from the logs and your ratings.
- Claude may ask for a bigger model or more effort within the cap. Anything above it needs your OK.
- Coding has its own table, in its Claude Code configuration. Each coding task is estimated first, and gets a model and effort within the caps. You confirm the choice.
- Model names live in config, never in code. Each local role is set in config and evaluated on its own.

## Consequences

- Tests use a fake model and never name a real one.
- The nightly report compares each coding estimate with what the task took, and proposes changes to the table.
