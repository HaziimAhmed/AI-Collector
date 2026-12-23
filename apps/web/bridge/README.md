# AI-Collector bridge

A small local server that lets the app use the engine on this computer: read its facts, run its checkers,
run its offline analyzers on the owner's files, and keep saved results in one local file. It never changes
the engine, never calls an AI provider and never uses the network. Every answer says `live: false`.

Start it with `npm run bridge`. It listens on `http://127.0.0.1:8787` and answers only the app at `http://localhost:8080`.

## Endpoints

| Method | Path | Returns |
| --- | --- | --- |
| GET | `/status` | engine commit, approved stage (1), locked stages, permissions (all false), `live: false` |
| GET | `/agents` | the engine's 14 roles (fixed list of fields), `checkRegistry()` result, permissions |
| GET | `/tasks` | the engine's 3 tasks with their roles and the order from `plan(task)` |
| GET | `/skills` | the 8 foundation skill files (name and first heading only) and each role's skill |
| POST | `/validate/:type` | the engine checker's result for a JSON item; `:type` is `research-input`, `research-output`, `audience-plan`, `competitor-input` or `lead-input` |

### Engine analyzers (Step 3D)

Every analyzer answer is `{ engineFunction, live: false, result }`, where `result` is exactly what the engine function returned.
When the engine refuses the input, the answer is 400 with `{ error: { code: 'invalid-input', message, details } }`: the engine's own reasons, shortened and masked as below.

| Method | Path | Body | Engine function |
| --- | --- | --- | --- |
| POST | `/analyze/performance` | `{ csv }` (an Ads Manager export) or `{ rows }`, plus optional `targetCost` | `readReport`, `fillKinds`, `adMetrics`, `suggest`, `warnings`, `totals`, `byCampaign`, `byKind` (src/modules/ads) |
| POST | `/analyze/leads` | `{ leads, spend?, minSample? }` or `{ csv }` (columns id, adSet, receivedAt, outcome, then one column per answer) | `analyzeLeadQuality` (the CSV is read with the engine's `parseCsv`) |
| POST | `/analyze/competitors` | the competitor input | `analyzeCompetitors` |
| POST | `/plan/audience` | `{ research, targetCost?, maxAdSets? }` | `proposeAudienceTests` |
| POST | `/recommend` | `{ plan?, adRows?, leadQuality?, targetCost? }` | `buildRecommendations` |
| POST | `/report` | `{ parts, title? }` | `buildReport` |
| POST | `/research` | a research input | the input is checked, then **423 locked**: research needs an AI provider (Stage 2) |
| POST | `/orchestrator/simulate` | `{ task }` only (owner decision Q6) | `orchestrator.run` on the fixed invented brief, with an offline runner: roles with an engine function run it, roles that need an AI model are placeholders |

Body limits: 1 MB and 250,000 values for `/analyze/performance`, `/analyze/leads`, `/plan/audience`, `/recommend` and `/report` (owner exports); 64 KB and 20,000 values everywhere else.

Anything else gets 404 (unknown address) or 405 (wrong method).

## Safety checks (in order)

1. `Host` must be `127.0.0.1:8787` or `localhost:8787`.
2. `Origin` must be exactly `http://localhost:8080`. A missing or `null` origin is refused, and so is `http://127.0.0.1:8080`.
3. No query string. The address must match a route exactly as typed.
4. The browser's permission check (OPTIONS) is granted only for that route's own method.
5. The header `X-AI-Collector-Client: app` is required. It is not a password: its job is to force the browser's permission check.
6. GET routes take no body. POST bodies must:
   - have the type `application/json`;
   - give a `Content-Length` and be at most 64 KB (1 MB on the export routes above);
   - be valid UTF-8 and a JSON object;
   - be at most 32 levels deep and hold at most 20,000 values (250,000 on the export routes);
   - contain no `__proto__`, `constructor` or `prototype` keys;
   - arrive within 2 seconds.

   At most 4 checks run at once. A refused body closes the connection.
7. The engine's error texts are cut to 50 items of at most 300 characters. E-mail addresses and long numbers in them are hidden.

`bridge/no-outbound.mjs` is loaded first and blocks every outgoing connection and every child process.
`bridge/engine-access.mjs` is the only file that loads engine code, from a fixed list of modules.
`bridge/analyze.mjs` is the only file that calls the orchestrator's `run()`, and only with its offline runner.
`gateway.mjs`, the adapters, F4, `isolation.mjs` and `run.mjs` are never loaded.

Engine facts are read once at start. Restart the bridge after an engine change.

## Tests

`npm run test:bridge` runs `src/test/bridge.test.ts` (Step 3a), `src/test/bridge-3b.test.ts` (Step 3b), `src/test/bridge-3d.test.ts` (Step 3D: every analyzer answer is compared with the engine function run directly, and the orchestrator decision equals the saved demo sample for every task) and `src/test/bridge-store.test.ts` (the local project store). Each test bridge uses its own temporary data folder. Result on 2026-12-12: 49/49 with `EXPECT_PRIVACY_FIX=1` (the engine privacy fix applied).

## Using it from the app (Step 3c)

1. In one terminal, in the main folder: `npm run bridge`
2. In a second terminal: `npm run dev`, then open **http://localhost:8080** (exactly this address; `127.0.0.1:8080` and `vite preview` on port 4173 are refused by the bridge).

The app checks the bridge every 15 seconds and shows the result in the header ("Engine connected · df4e836 · Stage 1", or "Engine bridge not running"). Where it is used:

| Screen | Bridge data shown |
| --- | --- |
| Engine bridge (`/engine`, new) | status, the 14 engine roles and registry check, task order, foundation skills, and a checker for the 5 item types |
| Agents → Engine marketing team | compares the app's copy of the role registry with the engine's, field by field |
| Skills library | the engine's 8 foundation skills, and which role uses each |
| Chief Orchestrator | the engine's own planned order for its 3 tasks |

The code is in `src/api/bridge/bridgeClient.ts` (client), `src/hooks/useBridge.ts` (hooks), `src/components/bridge/` and `src/pages/Engine.tsx`.

The client:
- sends `X-AI-Collector-Client: app`, never cookies or keys;
- gives up after 5 seconds;
- refuses any answer with an unexpected shape, a live claim, or an unlocked permission;
- never shows demo data in place of a missing bridge answer.

With `VITE_API_MODE=http`, the app's API is `src/api/bridge/engineApi.ts`, built on this one client (the old `HttpApi` is gone). Marketing screens read the newest saved result of each kind in the chosen engine project; with nothing saved they say so. Only "Users" still says "Not offered by the bridge yet" (owner decision Q7): there is no sign-in service.

Tests:
- `src/test/bridge-client.test.ts`: the client.
- `src/test/bridge-integration.test.ts`: the real client against the real bridge and engine.
- `src/test/engine-page.test.tsx`: the screens.

## The first real workflow (Step 3D)

| Screen | What it does |
| --- | --- |
| Engine analysis (`/analysis`, new) | the owner loads an Ads Manager CSV and a lead outcomes CSV (and optionally a research document and competitor observations); the engine returns performance advice, lead quality, an audience plan, competitor analysis, recommendations and a report (download as Markdown). Nothing is saved: results disappear on reload |
| Chief Orchestrator | "Run a task in the engine orchestrator": the engine's own `run()` for its 3 tasks, with its decision, reasons and role statuses |
| Performance (demo) | the advice column is now the engine's own ads-rules output (saved engine sample), not an app copy of the rules |

## The local project store (integration, 2026-12-12)

The bridge opens the engine's own store module (`src/store/store.mjs`, Node's built-in `node:sqlite`; no package added) on **one file**:

- default: `AI-Collector-data/collector.db` next to the repository folder (outside it);
- another folder: `npm run bridge -- --data <folder>` (the tests use a fresh temporary folder each time).

The file is checked when it opens (integrity and audit chain). If the check fails, every store route answers 503 with the reason, and the screens show the store as closed, never as empty.

| Route | What it does |
| --- | --- |
| `GET /store/status` | available, schema version, integrity, audit chain, project count (never a folder path) |
| `GET /projects`, `POST /projects/create {name}` | list or create projects; a name with personal data is refused |
| `POST /projects/items {projectId}` | the project's saved results, newest first; nothing from other projects |
| `POST /projects/items/save {projectId, title, result}` | saves one result; only a known engine format and version (or the app's performance view), never `live: true`, never personal data or secrets; 1 MB limit |
| `POST /approvals/record`, `/approvals/list` | records the owner's approve or refuse on one exact text; the text is stored as a fingerprint and never returned. **A record only: nothing is executed, published or spent** |
| `GET /audit` | the newest 200 audit records and the chain check |
| `POST /store/backup {}` | copies the file into `AI-Collector-data/backups/` and audits it |

All the safety checks above apply to these routes too (origin, header, method, content type, size, rate limit).

## The orchestrator: the engine decides

`bridge/offline-runner.mjs` is the one offline stand-in runner, used by `/orchestrator/simulate` and by the sample generator. Roles with an engine function run it on the fixed invented brief (owner decision Q6); roles that need an AI model return labelled placeholders. It is marked `offline: true`, which the engine's approval gate requires before `run()` will start. The app's own decision code (review loop, votes, conflicts) was removed: `src/core/orchestrator.ts` keeps only the safety screen, a catalogue team suggestion and the objective-to-task mapping.
