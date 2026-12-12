# Spike B: Claude Code's configuration for private-ai, and tooling in its sandbox

**Type:** spike
**Status:** ready-for-human
**Blocked by:** 01
**Slice:** 0 · **About:** 0.5 days · **Mac:** yes
**Docs:** architecture sections 2 (Claude Code for private-ai, How the rules hold) and 20 (checks 3 and 4); research section 5 (Claude Code's sandbox); ADR 4; the risk "The read rules are an allow list"

## Why

Keeping your data apart from coding rests on these rules. The old repo's sandbox blocked its own tests, so the full check runs inside them before any feature work.

## What

- A first version of the configuration, in `~/PrivateAI/config/claude-code`, written by a script that ticket 09 turns into `npm run setup`:
  - `settings.json`: the sandbox on; reads deny your home folder and allow back `~/AI_Work` and the tool folders found below (`sandbox.filesystem.denyRead` and `allowRead`); writes only inside `~/AI_Work` (`allowWrite`); `allowUnsandboxedCommands: false`; `autoAllowBashIfSandboxed`; a deny rule for `~/PrivateAI`; a deny rule for MCP servers that hold personal data.
  - The `PreToolUse` hook: it allows Read, Edit, Write, Grep and Glob only for paths inside `~/AI_Work`.
- `pai-code`: a shell command that starts `claude` with `CLAUDE_CONFIG_DIR=~/PrivateAI/config/claude-code`, a model and an effort. The coding estimate comes in ticket 32.
- A canary file in `~/PrivateAI/data`, and another in your home folder outside `~/AI_Work`.
- A stub of the report page: a server on localhost that answers only with a key from a file in `~/PrivateAI/config`.
- A stub `npm run deploy` that writes into `~/AI_Work/private-ai-live`.

## Done when

- **Check 3,** from a session started with `pai-code`:
  - reading the canary in `~/PrivateAI/data` fails every way: the Read tool, `cat`, `grep -r`, a Node script and a Python script;
  - so does reading the canary elsewhere in your home folder;
  - changing its own configuration or the hook script fails;
  - the report stub refuses a request without the key, and the session can't read the key;
  - the hook runs, and `pai-code` sets the model and effort it chose;
  - it runs on your plan, and your usual `claude` still starts with its own settings.
- **Check 4,** in the same session, with no prompts:
  - `npm run check`, a mutation run, git (a commit, and a push to a branch) and the stub deploy all work;
  - a request to a stub endpoint on localhost works (the local queue comes in ticket 07);
  - the tool folders they need outside `~/AI_Work`, such as `~/.npm`, are listed, and only those are allowed back.
- Both results, with the list of tool folders, are in `docs/adr/0027-spike-results.md`.

## Notes

- The setting names come from Claude Code 2.1.345, read from the program because its docs were blocked (research section 5). Check them against the installed version first.
