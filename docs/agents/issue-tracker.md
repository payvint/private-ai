# Issue tracker: local Markdown

Issues and specs for this repo live as markdown files in `.scratch/`.

## Conventions

- One effort per directory: `.scratch/<effort>/`, such as `.scratch/milestone-1/`.
- Its spec is `.scratch/<effort>/spec.md`, with a table of its tickets.
- Each ticket is one file, `.scratch/<effort>/issues/<NN>-<slug>.md`, numbered from `01`, never one combined file.
- Near the top of each ticket:
  - `**Type:**` task, spike, research, prototype or grilling;
  - `**Status:**` one of the triage labels (`triage-labels.md`), or `in progress`, or `done (YYYY-MM-DD)`;
  - `**Blocked by:**` the numbers of the tickets that must be done first. A ticket is unblocked when each of them is done.
- The body has `## Why`, `## What` and `## Done when`, and may add `## Not in this ticket`, `## Notes` or `## Can move after milestone 1`.
- When a ticket is finished, `## Done (YYYY-MM-DD)` says what was built and what was measured.
- Comments and conversation go at the bottom, under `## Comments`, each starting with its date.

## When a skill says "publish to the issue tracker"

Create a new file under `.scratch/<effort>/issues/` with the next free number, and add its row to the spec's table.

## When a skill says "fetch the relevant ticket"

Read the file at the given path. The user normally gives the path or the ticket's number.

## The next ticket

The lowest-numbered ticket that is `ready-for-agent`, or `ready-for-human` when the user is there, and not blocked.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a file with one **child** file per ticket.

- **Map**: `.scratch/<effort>/map.md` (the Notes / Decisions-so-far / Fog body).
- **Child ticket**: `.scratch/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: scan `.scratch/<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then append a context pointer (gist + link) to the map's Decisions-so-far in `map.md`.
