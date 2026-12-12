# General requests: Claude's plan, the checks and the runner

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 23
**Slice:** 5 · **About:** 0.75 days · **Mac:** at the end, for real plans
**Docs:** architecture sections 4 (Running, Asking you, Resuming), 8 (Plans, placement and model choice), 11 (General request) and 18 (Workflows or ops); ADRs 5, 8 and 25

## Why

Anything that isn't a workflow gets its plan from Claude, and code checks where every step runs before anything runs.

## What

- `src/core/plan.ts`: the plan schema of section 8: a goal, and steps with an id, where each runs, an op or an instruction, inputs, model, effort and a short label.
- **The op catalog:** every op declares its inputs and outputs, their labels, and which outputs may go back to Claude.
- **The planner:** Claude plans the rewritten request through the gateway, with the plan schema as structured output (Sonnet at medium effort, capped at Opus, high).
- **Checks, by code:** every op exists in the catalog; any step with a private input runs on the Mac; a Claude step sees only public inputs; model and effort are within the caps, and above a cap you're asked with [Approve] [Deny] [Comment]; at most N steps and M Claude calls per task.
- **The runner:** runs the steps in order, each as a task step with its label. Research steps get only WebSearch and WebFetch.
- **Waiting and resuming:** a step that needs you asks and sleeps; your answer resumes it, with the context rebuilt from the record.
- **The general workflow:** rewrite, ask if unsure, plan, check, run, reply.

## Done when

- Tests with the fake model: the example plan of section 8 passes the checks and runs; a plan that gives a private input to a Claude step is refused; a step above its cap asks; the step limits hold; a waiting step resumes after a restart.
- On the Mac: a few real general requests, planned by Claude and checked, with each step's place visible in the call log.
