# ADR 8: Code decides placement

**Status:** accepted, 2026-12-12
**From:** architecture, sections 1 (principles 2 and 6) and 8 (Checks by code); research, section 2

## Context

- In the old repo, placement decided by code worked. Checking the planned text missed a value the planner didn't list ("type 2 diabetes").
- A model alone must never decide what is private.

## Decision

- Code decides where each step runs. A model may only suggest.
- A step with any private input runs on the Mac, always.
- A Claude step sees only public inputs, and gets no tools that touch the Mac: no tools at all, or web search and fetch only.
- Code checks every plan: each operation exists in the catalog, placement, model and effort within the caps, and at most N steps and M Claude calls per task.

## Consequences

- From a private step, only a yes or no, a choice from a fixed list, or a number in a range flows back to Claude. Free text only after the rewrite's checks. Each operation declares which outputs may go back.
- Coding sessions are the one exception to "no tools": they work inside `~/AI_Work` only (ADR 4).
