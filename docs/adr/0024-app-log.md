# ADR 24: The app log

**Status:** accepted, 2026-12-12
**From:** architecture, section 9 (The app log)

## Context

- Model calls are in the call log, but the service also has its own events: starts and stops, deploys, errors, crashes, timeouts, retries and slow steps.
- An error in the database itself must still get logged.

## Decision

- The service logs its own events and errors on the Mac, apart from the call log, as daily files in `~/PrivateAI/data/logs`, kept for 30 days.
- Each entry has a time, a level, the component, the task and step if any, an error code, and the stack trace for an error.
- The nightly job reads it and proposes fixes, in public wording you approve.

## Consequences

- The app log is private, since an error can quote your data.
- `npm run status` shows recent errors by code, never message text.
