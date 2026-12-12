# Telegram: polling, order, pairing, replies and buttons

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 10
**Slice:** 1 · **About:** 0.75 days · **Mac:** at the end, to pair your chat
**Docs:** architecture sections 4 (Intake) and 10; research section 7 (Bring over); ADR 14

## Why

Telegram is how you talk to it every day. No message may be lost or handled twice, even across a crash or a day with the Mac away.

## What

- `src/channels/telegram/`, using the old repo's long-polling and pairing approach:
  - long polling; each update is saved before the offset is confirmed; duplicates are skipped by update ID; updates are handled in order;
  - only your paired chat; anything else is ignored. You create the bot with BotFather and put its token in `~/PrivateAI/config`; pairing then takes a one-time code that you send from your phone;
  - every reply quotes your message, and the reply is the response itself;
  - questions show their choices as buttons, plus [Comment]. A button press goes to its task. [Comment] opens a reply to the question, and a plain reply to a question counts as a comment;
  - the commands of section 10 are registered. Each workflow's ticket connects its own;
  - photos are downloaded into `~/PrivateAI/data/photos`, up to 20 MB (used in ticket 34).
- Message text never goes into the app log.
- pi in your terminal never polls; only the service does.

## Done when

- Tests with a fake Telegram API: a crash after the save and before the confirm loses nothing and doubles nothing; the order holds; strangers are ignored; a button press and a reply reach their task.
- On the Mac: your chat is paired, and a test reply quotes your message.
