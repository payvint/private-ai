# Claude Code's configuration for private-ai, and `npm run setup`

**Type:** task
**Status:** ready-for-agent
**Blocked by:** 03
**Slice:** 0 · **About:** 0.25 days · **Mac:** at the end
**Docs:** architecture section 2 (Claude Code for private-ai, How the rules hold, Setup, once); ADR 4

## Why

Spike B proved the rules. This makes them the setup you run once, and can run again.

## What

- `npm run setup`, its first part:
  - creates `~/PrivateAI` with mode 0700, with `data/` and `config/`, and `~/AI_Work/private-ai-live/` with `releases/` and `outbox/`;
  - creates the report page's key in `~/PrivateAI/config`, with mode 0600;
  - writes Claude Code's configuration into `~/PrivateAI/config/claude-code`: the rules, the hook, the deny rules and the tool folders from spike B. It shows them for your review, and installs `pai-code`;
  - offers the one deny rule for your usual settings in `~/.claude`, and changes nothing else there;
  - gives the same result when it runs again.
- The service's part of setup, its sandbox profile and launchd entry, comes in ticket 10.
- `.claude/` in the repo holds only commands; `/tasks` and `/feedback` come in ticket 33.

## Done when

- Tests run setup twice on a temporary home folder, with the same result.
- On the Mac: setup runs, and spike checks 3 and 4 pass again with the installed configuration.
