# ADR 5: One planning path

**Status:** accepted, 2026-12-12
**From:** architecture, sections 1 (principle 1), 4 and 8; research, section 6

## Context

- The old repo had four overlapping planning mechanisms and two privacy models side by side. It was hard to reason about and kept being redesigned.

## Decision

- The task is the unit of work. Every request becomes a task.
- The typed plan is the only planning path. A workflow brings a fixed plan written in code. Any other request gets its plan from Claude, or from the local model in local mode.
- The same runner and the same log serve both.

## Consequences

- There is one place to check placement, caps and step limits: the plan checks (ADR 8).
- A saved plan from the nightly run is just another fixed plan.
- Claude returns plans through the SDK's structured output, a JSON schema, so they always parse.
