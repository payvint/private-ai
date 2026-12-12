# Training plans: the schema, the design and the fit

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 19
**Slice:** 4 · **About:** 0.75 days · **Mac:** at the end, for one real design
**Docs:** architecture sections 8 (Starting model table, Local mode) and 11 (Training plan, steps 3 to 5); ADRs 3 and 13

## Why

Claude designs the plan; code fits it to you on the Mac, with the dates, zones and days that Claude never sees.

## What

- **The plan schema:** weeks and sessions; the exercises, distances and paces; heart-rate zones by number; RPE or %1RM; and exactly how to do each one, as a watch workout needs it.
- **The design:** Claude designs the plan, or its next week, through the gateway, with the schema as structured output (Sonnet at medium effort, capped at Opus, high). In local mode the local model designs it in the same schema.
- Code validates it.
- **The fit,** in code, on the Mac: the dates, your heart-rate zones and the days you train. A missing number is asked once and stored.
- `/plan` is the optional shortcut.

## Done when

- Tests with the fake model: invalid plans refused; the fit's dates, zones and days; a missing number asked once.
- On the Mac: one real design from a synthetic brief, with what was sent checked in the call log.
