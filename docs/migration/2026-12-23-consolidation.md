# Migration record: one repository (2026-12-23)

AI-Collector used to be two projects, an engine and an app, that had to sit side by
side on one computer. They are now one repository.

This repository starts with the joined version as a single commit. The step-by-step
history before it stays private, because it holds working notes.

## What went where

| Before | Now |
| --- | --- |
| Engine project | `engine/`, `src/`, `tests/`, `docs/` |
| Parallel engine version with the AI hub, platform and outside services | `src/hub/`, `src/platform/`, `src/connectors/`, `skills/` |
| App project | `apps/web/` |
| End-to-end and privacy scripts, never under version control before | `tests/e2e/` |
| Release documents, never under version control before | `docs/release/` |
| [AI-Collector-release](https://github.com/HaziimAhmed/AI-Collector-release) | Not merged. It is an older snapshot, kept unchanged as a backup |

No third-party project was copied in. Packages are installed from npm, exactly as
locked in `apps/web/package-lock.json`.

## What changed in the code

1. The bridge finds the engine in its own repository. The store file stays outside it,
   in `AI-Collector-data/` next to the repository folder.
2. The bridge can also read the version in a linked Git worktree.
3. Saved samples are tied to a fingerprint of the engine files that produce them, not
   to a commit number.
4. The secrets test scans the whole repository, not only the app.
5. One set of commands at the top: `npm run setup`, `npm run check` and so on.

`docs/foundation/` and the approval rules did not change, and `approvedStage` is still 1.

## Tests before and after

| Suite | Before | After |
| --- | --- | --- |
| Engine | 207 tests: 206 pass, 1 skipped | 440 tests: 439 pass, 1 skipped |
| App and bridge | 226 tests: 225 pass, 1 fail | 415 tests: all pass |
| End to end | Not in the repository | 21 of 21 |
| Privacy probes | Not in the repository | 40 of 40 |
| App against engine contract | Not run | 20 of 20 |
| Bridge contract, strict | Not run | 30 of 30 |
| Known problems in packages | Not run | 0 |

No test was removed or switched off. The skipped test belongs to Stage 2, which is
locked.

**Not tested:** the app and bridge together in a browser on their real ports, a real
Ads Manager export, and any live AI provider.

## Rollback

- **After the merge into `main`:** `git revert -m 1 <merge commit>`, through a pull request.
- **Your saved data:** this version upgrades an older store file to format 2 and makes a
  backup first. To go back to an older version, restore that backup
  ([RECOVERY.md](../release/RECOVERY.md), section 4).
