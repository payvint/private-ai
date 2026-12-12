# Can slip: the first evaluation sets and the runner

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 35
**Slice:** 9 · **About:** 2 days · **Mac:** at the end, for real-model runs
**Docs:** architecture section 15 (Runner, Metrics); research section 2; ADR 21

## Why

Each part is measured on its own, on synthetic data, before the comparison of the designs.

## What

- **The first sets,** on the approved design: workflow or not, reading, privacy leaks and decomposition. Synthetic only.
- **The runner,** for design A and local mode:
  - each run in an isolated data folder;
  - its own Claude cap; it runs only when you start it or a job you set up starts it;
  - its real-model calls wait in the local queue as background work;
  - Claude reads only the reports.
- **Metrics:** success; latency, Claude tokens, estimated cost and local time; leaks, as exact and fuzzy matches of the set's fake values in what was sent to Claude, counted per path, with a judge for implied details; the leak rate's upper bound, from the old repo's code (`leak-rate.ts`).
- The sets run when their part changes, and in the nightly run.
- Designs B, C and D come after milestone 1.

## Done when

- The four sets run through design A and local mode on the Mac, and the first report is recorded here.
