# ADR 20: Your files and your Claude chat

**Status:** accepted, 2026-12-12
**From:** architecture, sections 11 (Starting from your files) and 14 (Learning from your Claude chat)

## Context

- You already have files with meal and activity statistics, and months of logging in your Claude chat.
- A file's columns can be mapped wrong, and a small model reading months of chat will make mistakes.

## Decision

- Your files start the database. The local model maps their columns, you check the mapping and the first rows, and code reads every row. Rows code can't read are listed, never guessed.
- Your Claude chat is not imported as logs. It is a dataset that a nightly-style run learns lessons, rules and better prompts from, each for your approval, and a private test set kept on the Mac.
- Everything runs on the Mac. Nothing goes to Claude.

## Consequences

- A saved mapping reads a file of the same kind without asking again, and reading a file twice is safe.
- Learning from your chat comes after milestone 1.
