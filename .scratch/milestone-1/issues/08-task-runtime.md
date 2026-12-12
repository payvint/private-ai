# The task runtime over pi-durable

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 04, 05
**Slice:** 0 · **About:** 0.25 days · **Mac:** no
**Docs:** architecture sections 3 (Task runtime) and 4 (Asking you, Resuming); research section 5 (pi-durable); ADRs 5 and 17

## Why

Every request is a task. Tasks wait for a time or for your answer without holding anything, and go on after a crash or a deploy.

## What

- `src/core/runtime/`, our interface, the only one workflows see:
  - define a task, whose phases are a workflow's steps, with versioned definitions;
  - ask you: record the question and sleep until the answer arrives as a signal;
  - sleep until a time, or until whichever comes first;
  - start and stop tasks, with child tasks that stop with their parent;
  - list the live tasks, each with its current step.
- Only the adapter imports pi-durable. Its task file is `~/PrivateAI/data/tasks.db`, with mode 0600.
- What each task did goes to the store's task records (ticket 05). The task file holds only where it stands.
- If spike check 8 failed: our own small runner, behind the same interface.

## Done when

- Tests on pi-durable's in-memory storage with a fake clock:
  - a sleeping task and a waiting task survive a restart;
  - the answer wakes the one, and the deadline the other;
  - a second answer is refused;
  - stopping a parent stops its children;
  - a task waiting across a new release keeps its definition's version.
- These tests run on every pi update (section 3).
