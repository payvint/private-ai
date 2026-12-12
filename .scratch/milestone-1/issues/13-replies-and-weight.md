# Replies with the number check, and weight end to end

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 12
**Slice:** 1 · **About:** 0.5 days · **Mac:** at the end
**Docs:** architecture sections 4 (Replying, Closing), 10 (Replies) and 11 (Weight); ADR 7

## Why

The reply is the response itself, and it shows what was understood, so a misreading is visible at once. Weight is the first workflow end to end.

## What

- The `reply` op: the local model writes the reply from the task's results, and code checks that every number in it is one that code read or computed.
  - A reply that fails the check is written again once, with the numbers that failed named. If it fails again, code writes a plain reply from the results. This fallback is this ticket's choice; the architecture only says that every number is checked.
- A message split into parts gets one reply per part.
- The weight workflow, a fixed plan of ops: store the weight; reply "Got it: 70.2 kg today".
- `/trend weight`, or "how's my weight going?": the 7-day average and the change, computed in code and phrased by the local model.
- Closing: a summary of 3 to 5 lines goes to memory, and candidate lessons are kept for the nightly run.

## Done when

- Tests with the fake model: a reply with a number code didn't produce is caught, and the fallback replies; the trend math; one reply per part.
- On the Mac: weights you send from your phone are stored and answered.
