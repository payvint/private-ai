# ADR 26: The report page

**Status:** accepted, 2026-12-12
**From:** architecture, sections 2 (How the rules hold) and 14 (The report on your Mac)

## Context

- The nightly report is long. On the Mac you want the full report, with every problem, the traces behind it and the proposed fix.
- Coding sessions can reach localhost, since the dev copy uses the local queue there.

## Decision

- The nightly report is also a page on localhost, opened with `npm run report` from your own terminal.
- It answers only with a key kept in `~/PrivateAI/config`, so coding sessions, which can't read that folder, can't read the page. Your browser keeps the key as a cookie for that page.
- A choice made there is the same answer as in Telegram, recorded once.
- The page listens only on localhost.

## Consequences

- The page shows private data on localhost, protected by a key only your own terminal can read.
- In a coding session, `npm run report` can't read the key, so it fails.
