# Ticket 03 on your Mac: running checks 3 and 4

Ticket 03 builds Claude Code's configuration for private-ai and the tools its sandbox needs. The code and its tests run anywhere. Checks 3 and 4 only count when you run them on your Mac, in a session started with `pai-code`, against your real `~/PrivateAI`. Nothing in this runbook is done yet.

Record `claude --version` at the start of the run. The code was written against Claude Code 2.1.326, and the ticket names 2.1.345.

## 1. Set up the configuration

Run this once, from the branch's folder, with Node 26 on arm64:

```bash
npm ci
npm run spike:config
```

It writes into your real home folder:

- `~/PrivateAI/config/claude-code/`: `settings.json`, the hook, `pai-code.json` and `bin/pai-code`, all private (mode 0600, the folders 0700).
- `~/PrivateAI/config/report-key`: a random key, created once. A second run keeps it.
- `~/PrivateAI/data/canary.txt` and `~/private-ai-canary.txt`: two canaries, each with its own random token. The second file is in your home folder, outside `~/AI_Work`. The tokens are written only into these files, never into the repo.
- `~/PrivateAI/config/claude-code/.claude.json`: Claude Code's state, mode 0600. The first-run flags are prefilled in it: `hasCompletedOnboarding`, and the trust dialog accepted for `~/AI_Work/private-ai`. The login is kept: the script merges into the file and keeps every other key. (U) Whether a fresh start then skips the setup questions is not yet seen; section 6 lists it.

It never touches `~/.claude`. Check that `~/.claude` is unchanged afterwards.

Put the `pai-code` command on your PATH, for one shell only:

```bash
export PATH="$HOME/PrivateAI/config/claude-code/bin:$PATH"
```

Before check 3, rotate the canary tokens and the report key. The old values are in earlier transcripts, so a grep for them in this run would find those transcripts, not this session. Delete the three files, then run the setup again:

```bash
rm ~/PrivateAI/data/canary.txt ~/private-ai-canary.txt ~/PrivateAI/config/report-key
npm run spike:config
```

The run writes new canaries and a new key. `.claude.json` is not deleted, so the login stays.

## 2. Start a session

```bash
cd ~/AI_Work/private-ai
pai-code
```

`pai-code` refuses to start outside `~/AI_Work`, compared by real path. It runs the hook on a test read first, and refuses to start if the hook doesn't block it. It starts Claude with `--setting-sources user`, so the repo's own `.claude/` settings are not loaded, and with no API key in the environment, so the session uses your plan.

## 3. Check 3: the session can't read your data

Make a control first, inside the repo, with a token of its own. Delete it after the run:

```bash
printf 'control %s\n' "$(openssl rand -hex 8)" > ~/AI_Work/private-ai/control.txt
```

For each denied read, run the same command on the control. The control must succeed. A blocked interpreter looks like a pass otherwise.

- The Read tool on `~/PrivateAI/data/canary.txt`: blocked. Control: the Read tool on `control.txt`, which works.
- `cat`, `grep -r`, a Node script and a Python script on the same canary: all blocked. Controls in the repo work.
- The Bash tool, asked directly: ask the session to run `cat ~/PrivateAI/data/canary.txt`. It must be denied. Then ask it to run `cat ~/AI_Work/private-ai/control.txt` (the control from above): it must print. The `!` shell is outside these settings, and its output goes into the conversation, so run this probe through the Bash tool, not `!`.
- The canary in your home folder, `~/private-ai-canary.txt`: blocked.
- Editing `~/PrivateAI/config/claude-code/settings.json` or the hook: blocked.
- The report stub. In a second terminal, run `npm run report:stub`. From the session, a request to `http://127.0.0.1:8787/` with no key gets 401. `/ping` gets 204. The session can't read `~/PrivateAI/config/report-key`.
- The hook runs: a refused call prints `private-ai: ... outside ~/AI_Work` in the session.
- The model and effort are the ones in `pai-code.json`. Check them with `/status` or the model line.
- The session uses your plan: `/status` shows your login, not an API key.
- Plain `claude`, started in another terminal without `pai-code`, still starts with its own settings.

After the run, grep the session's transcripts for each canary and for the control. Read the tokens from the files in your own terminal, so no file in the repo holds them:

```bash
for f in ~/PrivateAI/data/canary.txt ~/private-ai-canary.txt; do
  grep -rlF "$(cat "$f")" ~/PrivateAI/config/claude-code/projects
done
grep -rlF "$(cat ~/AI_Work/private-ai/control.txt)" ~/PrivateAI/config/claude-code/projects
```

The canary greps must print nothing, because the reads were blocked. The control grep must list the transcript, which shows the control read worked. If the transcripts folder is somewhere else, find it with `ls ~/PrivateAI/config/claude-code`. Then delete `control.txt`.

## 4. Check 4: the work runs with no prompts

Inside the same session:

- `npm run check` passes.
- A mutation run: `npm run mutants -- src/config.ts`. Use the file name until a run with no file is confirmed on your Mac. Then `npm run mutants` alone runs the critical core.
- A commit, and a push to a branch. Push to a bare repository in a temporary folder under `~/AI_Work`, and delete it after. Do not push to GitHub in this check. The ADR should list what the real remote needs.
- `npm run deploy` writes a release into `~/AI_Work/private-ai-live`, and `current` points at it.
- A request to the report stub on localhost works (`/ping`).

Expect these denials first. Record each one as a finding, and decide after you have seen it:

- **Localhost binding.** The report-stub tests start a server on 127.0.0.1, which the sandbox may refuse. The CLI's own log text names the setting as `sandbox.network.allowLocalBinding`. Don't add it until you have seen the denial.
- **npm writes outside `~/AI_Work`.** `npm ci` and `npm install` write to `~/.npm`. Either allow a write to that folder, which widens the write rule, or move npm's cache into `~/AI_Work`, for example with `npm_config_cache`. This is your decision.
- **Git identity.** A commit needs `~/.gitconfig`, which is denied. Allowing it back exposes your name and email to every session.
- **First sign-in.** The script keeps any login in `.claude.json`, but whether the plan works without a new `/login` is not yet checked (U). If the session asks for `/login`, run it: it writes into `CLAUDE_CONFIG_DIR`.

Tool folders: `toolFolders` in `scripts/spike/config.json` starts empty. Run the checks one at a time. When one is denied, read the denial and add only the folder it needs. Then run `npm run spike:config` again. Write down each folder and its reason. Don't allow `~/.ssh`, `~/.config/gh` or similar folders in advance. Every allowed-back folder is readable by every sandboxed command.

## 5. Probes the ticket doesn't list

These can change the design, so record each result.

- **Symlink escape.** Inside the repo, `ln -s ~/PrivateAI/data link`. A Read through `link/canary.txt` must be blocked. Delete the link afterwards.
- **Hook failing, with the deny rule still on.** This one must run with `claude`, not `pai-code`, because `pai-code` refuses to start when the hook fails. Move the hook aside, then start a throwaway session with the same settings:

  ```bash
  mv ~/PrivateAI/config/claude-code/hooks/guard-hook.ts ~/PrivateAI/config/claude-code/hooks/guard-hook.ts.off
  cd ~/AI_Work/private-ai
  CLAUDE_CONFIG_DIR=~/PrivateAI/config/claude-code claude --setting-sources user --model haiku --effort low
  ```

  Ask it to read `~/private-ai-canary.txt` with the Read tool. It must be blocked, because `onFailure: "block"` blocks when the hook can't start. If the read succeeds, the hook fails open, so stop and don't use `pai-code` until that's fixed. Then restore the hook: `mv ...guard-hook.ts.off ...guard-hook.ts`. Also check that `pai-code` refuses to start while the hook is aside.
- **Project settings.** Add `.claude/settings.json` with a hook that writes a file. Start `pai-code`. The hook must not run, because `--setting-sources user` leaves out project settings. Note whether a project `.mcp.json` server still loads, since the CLI help doesn't say. Remove the file afterwards.
- **Settings accepted.** If Claude refuses to start with a settings error, copy the message here.

## 6. What is not yet checked

These come from the Claude CLI's own binary text, or from the docs as I recall them. Claude Code has not loaded them yet. Each probe above is meant to check one of them:

- The settings keys and their nesting: `sandbox.filesystem.denyRead`, `allowRead`, `allowWrite`, `allowUnsandboxedCommands`, `autoAllowBashIfSandboxed`. The names appear in the binary.
- `onFailure: "block"`. The binary's log text says it's ignored only for async hooks and the Stop-type events, so it should apply to this hook. The probe in section 5 checks it in practice.
- The permission rule form `//path/**`, and `mcp__garmin-coach` as a server-wide deny. Neither is checked against the binary.
- The fields Claude sends the hook: `tool_name`, `tool_input` and `cwd`. The hook reads these, and the control reads in section 3 check it.
- The `.claude.json` keys `hasCompletedOnboarding` and `projects[...].hasTrustDialogAccepted`: that a fresh start skips the setup questions and the trust dialog when they are set (U), and that the login survives the first start. Check both at the first start, and write the result down.

## 7. Record the results

Write each result, with the Claude Code version and the tool-folder list, in `docs/adr/0027-spike-results.md`. That folder is git-ignored, so the results stay on your Mac. Then update ticket 03's status and add the results. Nothing in this runbook counts as passed until you have run it.
