# Integration status

Every point where AI-Collector connects to something, and how far it is. **Nothing
is connected to a real service**, and no real service was contacted in any test.
What each outside service would need is in [CONNECTOR-SPECS.md](CONNECTOR-SPECS.md).

## Matrix
One status for each of the 21 integration points:

- **A** = implemented and tested with mocks.
- **B** = connected to a real service.
- **C** = requires credentials or authorization.
- **D** = not implemented or blocked.

**Count: A = 16, B = 0, C = 2, D = 3**. No point is connected to a real service. Nothing real was contacted.

| # | Integration point | Status | Evidence test files | Remaining |
| --- | --- | --- | --- | --- |
| 1 | AI Connector core (stand-in provider, adapter interface, caps, masking, approval) | **A** | engine `connector.test.mjs`, `connectors-audit.test.mjs`, `release-fixes.test.mjs`; app `connector-page.test.tsx` | Masking is pattern-based and English only. |
| 2 | Live provider (any real model API) | **C** | engine `providers.test.mjs` (Anthropic adapter template, request/reply mapping and retries with a local fake, refused by the connector even with a key), `hub-providers.test.mjs` | an Anthropic template exists and is locked three ways (Stage 2, empty host list, no key). OpenAI and Gemini have no engine price yet, so they cannot run. Needs your Stage 2 approval and your own key. |
| 3 | Key / credential store | **A** | `connector.test.mjs`, `connectors-audit.test.mjs`; app `connector-page.test.tsx` (key never held) | Memory only; no key is ever entered. |
| 4 | Spending caps and spending book | **A** | engine `spending-days.test.mjs`, `release-fixes.test.mjs`; app `spending-restart.test.ts` (real process restarts), `connector-approvals.test.ts` | Rehearsal numbers only: the stand-in spends no real money. |
| 5 | Approval gates (single-use, bound to the text, 10-minute expiry) | **A** | app `connector-approvals.test.ts`, `release-readiness.test.ts` (replay), `connector-page.test.tsx` | Proves the caller saw the text, not that a person clicked. |
| 6 | Bridge route table (33 routes, one method each) | **A** | app `bridge-integration.test.ts`, `security.test.ts`, contract checks | None. |
| 7 | Bridge connector routes `/connector/*` and the app screen `/connector` | **A** | app `bridge-connector.test.ts`, `connector-page.test.tsx` (English and Arabic), `connector-approvals.test.ts` and `spending-restart.test.ts` (audit record per run, real process) | every run now writes one hash-chained audit record, never the text. |
| 8 | Engine-to-app contract (`/validate`, `/analyze/*`, `/plan`, `/recommend`, `/report`, `/orchestrator/simulate`) | **A** | `engine-contract.test.ts`, `engine-parity.test.ts`, `npm run test:contract` | Engine facts are read once at bridge start. |
| 9 | Research route `POST /research` | **D** | `bridge-3d.test.ts` (always 423/400 below Stage 2) | Locked by design. |
| 10 | Research gateway "Route B" | **A** | engine `intel-gateway.test.mjs` | Stand-in transport only; not loaded by the bridge on purpose. |
| 11 | Claude Code route "Route A" (F4) | **C** | engine `stage0.test.mjs`, `sandbox.test.mjs`, `outbound.test.mjs`, `apikey.test.mjs` | Needs your Stage 2 approval and your own key. Refused before any program starts. |
| 12 | Meta Ads import (Ads Manager CSV export, read only) | **A** | app `bridge-3d.test.ts` (performance), `check-data.test.ts`; engine `ads.test.mjs` | Column names English only. No ad account is read. |
| 13 | Meta Ads live API, publishing or budget changes | **D** | app `connectors-audit.test.ts` (catalogue honesty) | Not implemented and blocked by the approval rule (CLAUDE.md section 8). |
| 14 | CSV import (leads CSV, brief files) | **A** | app `bridge-3d.test.ts` (lead outcomes CSV), `core.test.ts`, `check-data-invented.test.ts` | Local text only. Google Sheets itself is not connected. |
| 15 | CSV / Markdown export | **A** | app `creative.test.ts` (formula-injection guard) | None. |
| 16 | Local project store (SQLite), audit chain, backup and restore (open and closed store) | **A** | engine `store.test.mjs`, `release-fixes.test.mjs`; app `bridge-store.test.ts`, `bridge-store-archive.test.ts`, `release-readiness.test.ts`, `engine-projects.test.tsx` | Single user, one file on this computer. |
| 17 | AI Hub departments and agent profiles (26 profiles, 11 runnable) | **A** | engine `departments.test.mjs`, `hub-providers.test.mjs`; app `hub-page.test.tsx` (the `/hub` screen, English and Arabic) | Catalogue profiles cannot reach the connector. |
| 18 | Orchestrator and agent registry (agent-to-connector routing) | **A** | engine `orchestration.test.mjs`, `hub-providers.test.mjs` | Roles return placeholders only. |
| 19 | Integrations catalogue (31 services) | **D** | app `routes.test.tsx`, `connectors-audit.test.ts` (statuses honest) | None is connected; every real service needs a backend and your sign-in. |
| 20 | Outbound guard / no network | **A** | engine `outbound.test.mjs`, `tests/no-network.mjs`; app `bridge.test.ts` | None. |
| 21 | Secrets in code, logs and patches | **A** | app `connectors-audit.test.ts`, `release-privacy.test.ts` | None found. |

## Limits

- The research gateway, the Claude Code route and the model connector are three
  separate routes. They should become one before any live use.
- Masking follows patterns and is written for English. Names in free text are not caught.
- Real sign-in, real rate limits and real timeouts are untested, by design.
- `src/connectors/` (sign-in, encrypted vault and status for seven outside services)
  was added on 2026-12-23. It is tested against a fake local provider and is not
  wired to the app. See [its architecture](../connectors/ARCHITECTURE.md).
