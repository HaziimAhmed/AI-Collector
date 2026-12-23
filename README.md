# AI-Collector

[![Check](https://github.com/HaziimAhmed/AI-Collector/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/HaziimAhmed/AI-Collector/actions/workflows/check.yml)

A marketing intelligence workspace that runs on your own computer. It reads ad
reports and lead files, applies clear Keep / Fix / Stop / Wait rules, plans
campaigns, drafts ad copy in English and Arabic, and keeps every decision in a
tamper-evident local log.

It is built around one idea: **AI may advise, but a person decides.** An approval
covers one exact text, works once and expires. Personal data is masked or refused
before it goes anywhere.

![The dashboard in demo mode, with every number labelled as simulated](docs/images/dashboard.jpg)

## What works today, and what does not

| Works, offline and tested | Not connected or not finished |
| --- | --- |
| Ad report and lead analysis from CSV files | No AI provider. Live AI calls are locked in [engine/policy.mjs](engine/policy.mjs) |
| Campaign planning and copy templates | No ad account. Launching a campaign is locked |
| Offline orchestrator with approval gates | Agents that need an AI model return labelled placeholders |
| Local project store with a hash-chained audit log | Sign-in is simulated, so do not put this on the internet |
| English and Arabic screens | Three engine modules have no screen yet |

The app labels every simulated number as simulated. The full list is in
[Known limitations](docs/release/KNOWN-LIMITATIONS.md).

## Install

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 26 or newer
(check with `node -v`).

```sh
git clone https://github.com/HaziimAhmed/AI-Collector.git
cd AI-Collector
npm run setup
npm run dev
```

Open <http://localhost:8080> and pick a demo profile. This is demo mode, with
invented data. To use the real local engine, follow
[section 4 of the app's readme](apps/web/README.md#4-connecting-the-real-engine-local-bridge).

## Check that everything works

```sh
npm run check
```

It checks types, builds the app and runs every test: engine, app, bridge, contracts,
privacy probes and one full workflow over HTTP. GitHub runs the same command on
Windows and Linux for every pull request. One engine test is skipped on purpose: it
belongs to live AI calls, which are locked.

| Command | What it does |
| --- | --- |
| `npm run setup` | Installs the app's packages, exactly as locked |
| `npm run dev` | Starts the app on port 8080 |
| `npm run bridge` | Starts the local bridge between app and engine (port 8787) |
| `npm run test:engine` | Engine tests |
| `npm run test:app` | App and bridge tests |
| `npm run test:e2e` | One full workflow, on a free port with throwaway data |
| `npm run test:privacy` | 40 probes that personal data and secrets are refused or masked |
| `npm run test:contract` | App, engine and bridge still agree with each other |
| `npm run samples` | Regenerates the app's saved engine samples after an engine change |

## What is where

| Folder | What it holds |
| --- | --- |
| `apps/web/` | The app (React, TypeScript), and `apps/web/bridge/`, its local link to the engine |
| `engine/` | Stage policy, privacy guard, limits, approval and sandboxed research |
| `src/` | Marketing rules, orchestrator, store, connectors and AI hub. No packages needed |
| `skills/` | Prompt skills for the AI hub (read as text, never run as code) |
| `docs/` | How it works, plans, release notes and the migration record |
| `tests/` | Engine tests, and `tests/e2e/` for end-to-end checks |
| `samples/` | An invented Ads Manager report for practice |
| `data/` | Your private files. Git ignores everything in it except its readme |

Read next: [Architecture](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md) ·
[Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) ·
[Migration record](docs/migration/2026-12-23-consolidation.md)

## Permanent rules

- Nothing here may publish, change or spend on an ad without the owner's explicit
  approval for that exact action ([CLAUDE.md](CLAUDE.md), section 8).
- Real reports and lead files belong in `data/`, never in `samples/` or `tests/`.
- Keys and passwords never go into this repository.

## Licence

**Not chosen yet, so all rights are reserved for now.** The options are in
[docs/LICENSING.md](docs/LICENSING.md).

Built with [Claude Code](https://claude.com/claude-code).
