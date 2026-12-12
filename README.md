# private-ai

A personal assistant you talk to from your phone. It runs on your Mac, keeps your personal data there, and uses Claude only for work that needs none of that data.

It's a research project: how can an ordinary person use AI privately and effectively, on ordinary hardware, without a data center at home? It's built as one [pi](https://pi.dev) extension.

## Status

The design was approved on 2026-12-12. Milestone 1 is being built: logging food, weight and training from Telegram, training plans designed by Claude and fitted on the Mac, and a nightly run that proposes improvements for approval.

## How it works, in short

- Every request becomes a task with a typed plan. Workflows bring fixed plans; other requests get their plan from Claude.
- Code decides where each step runs. A step that touches private data always runs on the Mac, on a local model.
- Claude sees only public content, through Claude Code's SDK, with no tools that touch the Mac.
- When Claude isn't available, the local model does everything, and the replies say "(local)".
- Every model call is logged on the Mac, with enough to replay it.

## Docs

The docs speak to the person who runs it as "you".

- [Brief](docs/brief.md): what and why.
- [Research](docs/research.md): the evidence.
- [Architecture](docs/architecture.md): how. Its decisions are recorded as ADRs.
- [Milestone 1](.scratch/milestone-1/spec.md): the tickets.

## What it needs

A Mac with Apple silicon and 32 GB of memory, ollama with a local model, Node 26, a Claude plan for Claude Code, and a Telegram bot. Setup comes with milestone 1.

## License

Not chosen yet.
