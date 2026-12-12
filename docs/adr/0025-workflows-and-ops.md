# ADR 25: Workflows and ops

**Status:** accepted, 2026-12-12
**From:** architecture, section 18 (Workflows or ops)

## Context

- Plans, Claude's included, need a catalog of steps that code can check.
- The old repo mixed deciding what happens next with doing one thing.

## Decision

- An op does one thing, such as reading the food items in a message or pushing a workout. It declares its inputs, outputs and labels, and which outputs may go back to Claude. It never decides what runs next.
- A workflow is a fixed plan of ops, with its questions, its reply and what its context needs.
- Claude's plans and saved plans are made of the same ops.
- The rule: if it decides what happens next, it's a workflow. If it's one step that a workflow or a plan could call, it's an op. Anything two workflows need is an op.

## Consequences

- The plan checks look ops up in one catalog.
- A saved plan that needs a new op becomes a coding task.
