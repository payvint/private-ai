# `pai-code task`: the brief, the estimate and the coding table

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 31
**Slice:** 7 · **About:** 1 day · **Mac:** at the end
**Docs:** architecture sections 5 (Coding tasks) and 12 (Starting a task, The coding table); research section 5 (A configuration of its own); ADR 11

## Why

Each coding task gets the model and effort it needs, within a cap, and you confirm the choice.

## What

- `pai-code task <goal>`, for a task you start, and `pai-code task <n>`, for a coding task from the outbox:
  1. builds the brief: the goal, acceptance criteria, the relevant files and docs, and how to test;
  2. estimates the task: Haiku, at low effort, reads the brief through the SDK and returns its size and risk from a fixed list, with one line of reason. The brief holds only code and public wording;
  3. picks the model and effort from the coding table, within its caps;
  4. shows the choice, such as "Sonnet, medium effort: a feature within one slice". You accept it, or name another. A choice above the cap asks you to confirm;
  5. starts a fresh session with that model and effort, and the brief as its first message.
- The coding table lives in Claude Code's configuration for private-ai (section 12).
- `pai-code` alone starts an ordinary session on the table's default.
- The effort reaches the session through `effortLevel` in its settings, or the CLI's option, as spike B found.

## Done when

- Tests with the fake SDK: each size maps to its row; a choice above the cap asks.
- On the Mac: a small task starts on Sonnet at low effort, and its transcript shows that model and effort.

## Can move after milestone 1

- The estimate, if the milestone runs long (section 20). `pai-code task` then starts on the table's default.
