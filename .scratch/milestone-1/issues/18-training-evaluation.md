# Training evaluation: similar sessions and the goal

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 17
**Slice:** 3 · **About:** 0.75 days · **Mac:** at the end
**Docs:** architecture section 11 (Training log: Evaluation, Reply)

## Why

The reply to a training is its evaluation: how it compares with what you usually do, and whether you're on track for your goal.

## What

- The evaluation, in code:
  - against similar past sessions: the median of the last few of the same kind;
  - against the goal: the plan's progress once plans exist (ticket 22), and until then the goal in your profile.
- The reply: the local model writes it from the evaluation, with how you said it felt. The number check holds (ticket 13).

## Done when

- Tests: the median comparison, and the progress against a synthetic goal.
- **Slice 3 is used on the Mac:** you log your trainings by text for a few days and get their evaluations.
