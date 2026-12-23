# Skills

A skill is a text file (`SKILL.md`) that teaches an AI assistant how to do one kind
of job. This page explains where skills live and how to keep them safe.

## The three kinds

| Kind | Where | Who updates it |
| --- | --- | --- |
| **Project skills** | `skills/` (3 prompt skills for the AI hub) and `docs/foundation/skills/` (8 research methods) | This repository. `docs/foundation/` only with the owner's approval |
| **Global skills** | The user's own Claude folder, for every project | The owner |
| **Plugin skills** | Installed by Claude Code from a publisher's catalogue | The publisher, through a plugin update |

Global and plugin skills are deliberately **not** copied into this repository. A
copy would stop receiving updates and would soon differ from the original.

## Rules

1. Never delete or replace a working skill without a tested replacement and a copy
   of the original.
2. Install plugin skills from their publisher, not from a fork, so updates work.
3. Read a new skill before installing it. It is a set of instructions to an
   assistant that may have access to your accounts.
4. A skill never overrides the approval rules in `CLAUDE.md`.
