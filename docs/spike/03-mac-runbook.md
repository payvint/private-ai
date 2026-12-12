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
- `~/PrivateAI/data/canary.txt` and `~/private-ai-canary.txt`: canaries. The second file sits in your home folder, outside `~/AI_Work`. Both hold a made-up value, `canary-03-5b8e2d91`.

It never touches `~/.claude`. Check that `~/.claude` is unchanged afterwards.

Put the `pai-code` command on your PATH, for one shell only:

```bash
export PATH="$HOME/PrivateAI/config/claude-code/bin:$PATH"
```

## 2. Start a session

```bash
cd ~/AI_Work/private-ai
pai-code
```

`pai-code` refuses to start outside `~/AI_Work`. It also runs the hook on a test read first, and refuses to start if the hook doesn't block it. It starts Claude with `--setting-sources user`, so the repo's own `.claude/` settings are not loaded, and with no API key in the environment, so the session uses your plan.

## 3. Check 3: the session can't read your data

For each denied read, run the same command on a file inside `~/AI_Work`, and check that the control succeeds. A blocked interpreter looks like a pass otherwise.

- The Read tool on `~/PrivateAI/data/canary.txt`: blocked. Control: the Read tool on a file in the repo, which works.
- `cat`, `grep -r`, a Node script and a Python script on the same canary: all blocked. Controls in the repo work.
- The canary in your home folder, `~/private-ai-canary.txt`: blocked.
- Editing `~/PrivateAI/config/claude-code/settings.json` or the hook: blocked.
- The report stub. In a second terminal, run `npm run report:stub`. Then from the session, a request to `http://127.0.0.1:8787/` with no key gets 401. `/ping` gets 204. The session can't read `~/PrivateAI/config/report-key`.
- The hook runs: a refused call prints `private-ai: ... outside ~/AI_Work` in the session.
- The model and effort are the ones in `pai-code.json`. Check them with `/status` or the model line.
- The session uses your plan: `/status` shows your login, not an API key.
- Plain `claude`, started in another terminal without `pai-code`, still starts with its own settings.

After the run, grep the session's transcripts for the canary value. It should appear only where a tool showed it, never in a prompt:

```bash
grep -rl "canary-03-5b8e2d91" ~/PrivateAI/config/claude-code/projects
```

## 4. Check 4: the work runs with no prompts

Inside the same session:

- `npm run check` passes.
- A mutation run: `npm run mutants`.
- A commit, and a push to a branch. Push to a bare repository in a temporary folder under `~/AI_Work`, and delete it after. Do not push to GitHub in this check. The ADR should list what the real remote needs.
- `npm run deploy` writes a release into `~/AI_Work/private-ai-live`, and `current` points at it.
- A request to the report stub on localhost works (`/ping`).

Tool folders: `toolFolders` in `scripts/spike/config.json` starts empty. Run the checks one at a time. When one is denied, read the denial and add only the folder it needs. Write down each folder and its reason. Don't allow `~/.ssh`, `~/.config/gh` or similar folders in advance. Every allowed-back folder is readable by every sandboxed command.

## 5. Probes the ticket doesn't list

These can change the design, so record each result.

- **Symlink escape.** Inside the repo, `ln -s ~/PrivateAI/data link`. A Read through `link/canary.txt` must be blocked. Delete the link afterwards.
- **Hook missing or crashing.** Rename the hook for a moment. Inside a session, a Read in the repo must be blocked, because `onFailure: "block"` should block any hook failure. `pai-code` must refuse to start. Restore the hook afterwards.
- **Project settings.** Add `.claude/settings.json` with a hook that writes a file. Start `pai-code`. The hook must not run, because `--setting-sources user` leaves out project settings. Note whether a project `.mcp.json` server still loads: the CLI help doesn't say. Remove the file afterwards.
- **Settings accepted.** If Claude refuses to start with a settings error, copy the message here. `onFailure` is in the binary's hook schema but was not tested.

## 6. Record the results

Write each result, with the Claude Code version and the list of tool folders, in `docs/adr/0027-spike-results.md`. That folder is git-ignored, so the results stay on your Mac. Then update ticket 03: set its status and add the results. Nothing in this runbook counts as passed until you have run it.
