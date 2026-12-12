# private-ai

A personal assistant on your Mac, built as one pi extension: Telegram in, local models for anything private, and Claude, through Claude Code, for public work only. Both pi and Claude Code read this file.

In the docs and tickets, "you" is the user: the owner of the Mac, the phone and the data.

## Read first

- `docs/brief.md` (what and why), `docs/architecture.md` (how) and `docs/research.md` (the evidence). They were approved on 2026-12-12, change through git, and each decision is recorded as an ADR in `docs/adr/`.
- The ticket you're working on, in `.scratch/milestone-1/issues/`, and the milestone's `spec.md`.
- `GLOSSARY.md`, and the ADRs for the area you touch.

## Rules

- **No personal data in the repo, ever.** Tests, fixtures, examples and the dev copy (`.dev/`) use synthetic data only. Never ask for, read or copy real files from `~/PrivateAI`.
- **Code decides where a step runs.** A step with any private input runs on the Mac. Claude steps get no tools that touch the Mac. The gateway fails closed.
- **Tests never touch real things:** fake models, temporary databases, and never the real `~/PrivateAI`, Telegram, Garmin or a Claude login. No test names a real model or checks the wording of a prompt. pi-durable runs on in-memory storage with a fake clock.
- **Model names live in config,** never in code.
- **Small surface:** no file over a few hundred lines, few commands, one config file, and one slice at a time.
- **Deterministic first:** sums, trends, plan fitting and checks are code. Models read, check, rewrite, plan and write replies.
- **Private files** get mode 0600, in folders with mode 0700.
- **Versions:** pi, pi-durable and Claude Code's SDK are pinned exactly. Feature work doesn't change them.

## Working on a ticket

1. Set its `Status:` to `in progress`, and read the docs it lists.
2. Build it with its tests, within the ticket. Anything else you notice goes under the ticket's `## Comments`, or into a new ticket.
3. `npm run check` must pass: the typecheck, lint, tests with coverage, and CRAP. Long jobs print a short summary; read that, not the full output.
4. Commit, with the ticket's number in the message.
5. Add `## Done (YYYY-MM-DD)` to the ticket, with what was built and anything measured, and set `Status: done (YYYY-MM-DD)`. If the scope changed, update the ticket's row in the spec.

From ticket 10 on, `npm run deploy` deploys, `npm run status` shows the service, and `npm run rollback` goes back one release.

## Agent skills

- **Issue tracker:** markdown files under `.scratch/<effort>/`. See `docs/agents/issue-tracker.md`.
- **Triage labels:** `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human` and `wontfix`. See `docs/agents/triage-labels.md`.
- **Domain docs:** `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.

## Writing

Docs, tickets and replies use plain words and short sentences, address the user as "you", and mark anything not verified with (U).
