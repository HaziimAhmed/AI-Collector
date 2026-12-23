# Architecture

One repository, one product. Since 2026-12-23 the engine and the app live
together; before that they were two separate projects that had to sit side by side.

```text
browser  ->  apps/web (React)  ->  apps/web/bridge  ->  engine/ and src/  ->  collector.db
             localhost:8080        127.0.0.1:8787        plain Node modules    outside the repo
```

## The parts

| Part | Job | Talks to the internet? |
| --- | --- | --- |
| `apps/web/src/` | Screens in English and Arabic. Demo mode works without the bridge | No |
| `apps/web/bridge/` | The only door between app and engine: fixed routes, one accepted origin, size limits | No. Outgoing connections are blocked before any engine code loads |
| `engine/` | Stage policy, privacy guard, limits, approval, sandboxed research | Only after Stage 2, which is locked |
| `src/intel/` | Research documents, competitors, lead quality, recommendations, reports | No |
| `src/modules/` | Reading ad reports, metrics, Keep / Fix / Stop / Wait rules, brief format | No |
| `src/orchestration/` | Roles, task order, the offline orchestrator, department map | No |
| `src/store/` | One SQLite file with a hash-chained audit log | No |
| `src/connector/` | The AI **model** connector: masking, preview, single-use approval, spending caps. Mock provider only | No. The list of allowed hosts is empty |
| `src/connectors/` | **Outside services** (Google, Meta, Canva and others): sign-in, encrypted vault, status words | No. The default transport refuses everything |
| `src/hub/`, `skills/` | AI hub: which model, agent and tool does which job | No. Ends at the mock provider |
| `src/platform/` | Projects, tasks, permissions, campaign workflow and recovery on top of the store | No. Launch is a mock record |

### Used by the app today, and not yet

The bridge loads engine code from one fixed list
([apps/web/bridge/engine-access.mjs](../apps/web/bridge/engine-access.mjs)).

- **Used by the app:** the stage policy, `src/orchestration`, `src/intel`,
  `src/modules/ads`, `src/store` and `src/connector`.
- **Built and tested, but no screen or route uses it yet:** `src/hub`,
  `src/platform` and `src/connectors`.

The app's own Campaigns screen currently keeps its data in the browser, not in
`src/platform`. Joining the two is on the roadmap.

## Rules that shape the code

1. **The stage lock comes first.** `engine/policy.mjs` holds `approvedStage: 1`.
   Changing it is the owner's decision, never part of another change.
2. **One door.** The app reaches the engine only through the bridge, and the
   bridge only through `engine-access.mjs`.
3. **The engine has no packages.** It uses Node's built-in modules only.
4. **Private data stays out of Git.** `data/` is ignored, and the store file lives
   in `AI-Collector-data/`, next to the repository folder.
5. **`docs/foundation/` changes only with the owner's approval.**
6. **Honest labels.** Simulated is called simulated; nothing says Live unless a
   real check succeeded.

## Adding things

| To add | Put it in | Also |
| --- | --- | --- |
| A marketing calculation or rule | `src/modules/` or `src/intel/` | A test in `tests/`; `npm run samples` if results change |
| An engine function the app can call | the allowlist in `engine-access.mjs`, then a route | `apps/web/docs/BRIDGE-CONTRACT.md` and its checks |
| A screen | `apps/web/src/pages/` | English and Arabic text, and a test |
| An outside service | `src/connectors/catalog.mjs` | It stays off until the owner approves it |
| A hub skill | `skills/<name>/SKILL.md` | It is text; it is never executed |

## Folders this project does not have

The restructuring brief suggested `agents/`, `integrations/`, `packages/`,
`automation/` and `examples/` at the top level. They were not created, because
each would be empty or would only rename something that works:

| Suggested | Where it is |
| --- | --- |
| `agents/` | `docs/foundation/agents/` (definitions) and `src/orchestration/` (roles) |
| `integrations/` | `src/connector/` and `src/connectors/` |
| `packages/` | Nothing is shared between two apps yet |
| `automation/` | `.github/workflows/` |
| `examples/` | `samples/` and `engine/synthetic/` |
| `scripts/` | Repository tools; the app keeps its own in `apps/web/scripts/` |

## Documents that are not here

Some texts and comments mention `docs/foundation/security-boundaries.md`,
`docs/f4-test-plan.md` or `memory/LOG.md`. These are working notes and test records that
are kept private. What they concluded is in
[Known limitations](release/KNOWN-LIMITATIONS.md) and the [Roadmap](ROADMAP.md).

## More detail

[Orchestration](orchestration.md) · [Model connector](connector.md) ·
[Outside services](connectors/ARCHITECTURE.md) · [AI hub](hub/ARCHITECTURE.md) ·
[Bridge](../apps/web/bridge/README.md) ·
[Bridge contract](../apps/web/docs/BRIDGE-CONTRACT.md) ·
[Foundation](foundation/README.md)
