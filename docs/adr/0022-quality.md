# ADR 22: Quality and CI

**Status:** accepted, 2026-12-12
**From:** architecture, section 17; research, sections 6 and 7

## Context

- Most of the code is written by AI. Checks keep it readable and maintainable.
- In the old repo, tests that named a real model blocked everything, and process (ratchets, baselines, mutation everywhere) outweighed the product.

## Decision

- `npm run check` runs the typecheck, lint, tests with coverage, and CRAP per function, and prints a short summary. CI runs it on every push.
- Mutation testing covers only the critical core: the privacy boundary and the public writer, binding and reading, plan checks, local-mode switching, and the nutrition and plan-fitting math. Changed core files are tested on each push; the whole core once a week.
- Tests use fake models and temporary databases. No test names a real model or checks the wording of a prompt. pi-durable runs on in-memory storage with a fake clock.
- Long jobs never run through Claude. Claude reads only their summaries.
- The checks scripts, the mutants runner, the configs and the CI workflow come from the old repo, trimmed.

## Consequences

- CI never calls a real model, so it needs no Claude login.
- The checks start clean, with no baselines or ratchets: code that fails a threshold is fixed, not recorded.
- The core list is config, in `scripts/checks/checks.json`. Paths join it as their folders appear.
