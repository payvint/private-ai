# ADR 14: Telegram

**Status:** accepted, 2026-12-12
**From:** architecture, sections 4 (Intake, Notes while you wait) and 10

## Context

- Telegram is your phone link. It keeps unread messages for 24 hours, which covers the Mac being away.
- You want to see what was understood, and to know when a task is slow or waiting, without noise.

## Decision

- Long polling from the Mac, so no server is involved. Each update is saved before the offset is confirmed: at-least-once, in order, with duplicates skipped.
- Every message gets a reply quoting it, with the response itself.
- A note says what changed. A working task sends one every 10 minutes with its current step. A waiting task says so once. After waiting for another task, it says "Working on your task now".
- At night nothing repeats, and what waits for your answer goes on the morning list.
- Every question has its choices as buttons, plus [Comment]. A plain reply to the question works the same way.
- Only your paired chat is heard.

## Consequences

- A crash can't lose a message.
- Bot chats are not end-to-end encrypted, so Telegram's servers see the messages. This is an accepted exception, until your own app replaces it.
