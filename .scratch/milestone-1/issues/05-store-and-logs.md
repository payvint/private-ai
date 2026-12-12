# The store, the call log and the app log

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 01
**Slice:** 0 · **About:** 0.5 days · **Mac:** no
**Docs:** architecture sections 6 and 9; research section 5 (Node's built-in SQLite); ADRs 16 and 24

## Why

Every later ticket writes here: what each task did, the logs, memory, tool outputs and every model call.

## What

- `src/store/`: `~/PrivateAI/data/private-ai.db` through `node:sqlite`, in WAL mode, with mode 0600 in a 0700 folder.
  - The schema version is `user_version`, and numbered migrations upgrade it at start.
- The first tables (section 6):
  - task records: the plan, step results, questions and your answers, keyed by task and step, so a step that runs again after a crash doesn't write twice;
  - logs: weights first; meals, trainings and plans join with their tickets;
  - memory: profile facts with dates, lessons with IDs, versions and counters, and summaries of past tasks. A change adds a version and keeps the old one;
  - tool outputs, each with a digest and a label;
  - the call log, Telegram updates with the offset, and jobs.
- FTS5 with BM25 over lessons and past tasks, limited by label.
- A step's result and the records it writes are saved in one transaction.
- Backups: `VACUUM INTO` copies of the database and of the task file in `~/PrivateAI/data/backups`, keeping the last 7. `npm run backup` runs it; the nightly run calls it (ticket 28).
- `src/log/call-log.ts`: one record per model call, with the fields of section 9.
- `src/log/app-log.ts`: daily files in `~/PrivateAI/data/logs`, kept for 30 days. Each entry has a time, a level, the component, the task and step if any, an error code, and the stack trace for an error. It never goes through the database, so an error in the database still gets logged, and it never holds message text.

## Done when

- Tests on temporary databases cover: migrations from empty; a step's atomic write and its re-run; versions of a memory item; ranked search limited to public items; backups keeping 7; a call-log record; the app log's daily files and the 30 days.
- Files are created with mode 0600 and folders with 0700.
