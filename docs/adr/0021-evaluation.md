# ADR 21: Evaluation

**Status:** accepted, 2026-12-12
**From:** architecture, section 15; research, sections 3 and 7

## Context

- The old repo's evaluation sets were never checked, so nothing relies on them.
- Research question 3 asks whether this design beats the alternatives.

## Decision

- New sets, designed first, for your review: what each measures, how its cases are written, how big it must be, and how it is scored. Nothing from the old repo's sets.
- Each part is evaluated on its own: workflow or not, reading, follow-ups, privacy leaks, decomposition, nutrition and training plans.
- Then designs A, B, C and D, plus local mode, are compared on synthetic data.
- Leaks are counted per path, with an upper bound on the leak rate.

## Consequences

- Designs C and D send requests as written, so they only ever run on synthetic sets.
- Sets built from your real messages stay on the Mac.
- The evaluation runner uses your plan, so it has its own cap and runs only when you start it.
