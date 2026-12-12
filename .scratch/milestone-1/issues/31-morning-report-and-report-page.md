# The morning report, and the report page on your Mac

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 30
**Slice:** 6 · **About:** 0.75 days · **Mac:** at the end
**Docs:** architecture sections 2 (How the rules hold: the report page) and 14 (The morning report, The report on your Mac); ADR 26; the risk "The report page shows private data on localhost"

## Why

You go through the night's findings and approve them, in Telegram or on a page on your Mac. Only you can open that page.

## What

- **The morning report** reaches Telegram at 08:00 by default. It starts with the list (proposals and open questions), then the numbers, the problems, the trees to rate, the day's deploys, and anything missed or skipped. If the run is still going, it covers what's done, and the rest follows when it ends.
- **The report page** (`src/channels/report-page/`), served by the service on localhost only:
  - it answers only with the key in `~/PrivateAI/config` (setup created it, ticket 09). `npm run report`, in your own terminal, reads the key and opens the page; your browser keeps it as a cookie for that page. A request without the key gets nothing;
  - it holds the full report: the numbers; each problem with its findings, the traces behind them and the proposed fix; the task trees to rate; the questions still open;
  - you go through it there: [Approve] [Deny] [Comment] and the ratings. Each choice is the same answer as the Telegram button, recorded once: whichever you use first counts, and the other one updates;
  - while the run is going, it shows the progress, with [Stop];
  - past reports stay listed.
- [Run] [Don't] for Claude replays join the page with the replays, after milestone 1.

## Done when

- Tests: without the key, nothing, not even the list of reports; a choice on the page closes the Telegram question, and the other way round; a second answer is refused; [Stop] on the page stops the run.
- On the Mac: `npm run report` opens the page, and spike check 3's report check passes against the real page.
- **Slice 6 is used on the Mac:** a few nights, with the report gone through on the page and in Telegram.
