# ADR 16: One SQLite database

**Status:** accepted, 2026-12-12
**From:** architecture, section 6

## Context

- Everything private has to stay on the Mac, survive crashes, and answer queries and searches fast.

## Decision

- One SQLite database, `~/PrivateAI/data/private-ai.db`, through Node's built-in SQLite (`node:sqlite`), for memory, logs, task history, tool outputs and the call log.
- It sits next to pi-durable's task file (ADR 17).
- Memory items are versioned: a change adds a version and keeps the old one.
- Full-text search (FTS5 with BM25) ranks lessons and past tasks, with no embedding model.
- The schema carries a version number, and code upgrades it at start.
- Each night a copy of the database and of the task file goes to backups, and the last 7 are kept.
- Private files use mode 0600, in folders with mode 0700.

## Consequences

- A step's result and its records are saved together or not at all.
- In WAL mode, `/stats` in your terminal reads while the service writes.
- Node's SQLite is marked experimental on Node 22. Its API is small, and the tests cover the store.
- Not chosen: plain files (no transactions or queries), DuckDB (built for analytics, an extra native package), a vector database (not needed before embeddings).
