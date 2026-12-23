# AI-Collector bridge contract (authoritative)

Version 1.1, 2026-12-13. Baseline: engine `c74ff7e`, app `6c80517` plus the RC patches.
Covers `bridge/*.mjs`. Contract tests: `contract/bridge-contract.check.mjs` (run instructions at the end).
"MUST" rules are tested. Any change to the bridge must keep every MUST, or change this file and its tests
in the same patch, with the owner's review.

## 1. Process and network
- MUST listen on `127.0.0.1` only. The production port is `8787`. Tests use any free port, and the gate
  follows the actual listening port.
- MUST import `bridge/no-outbound.mjs` before any engine code (`server.mjs` line 1 or `node --import`). After
  that, the process cannot open outgoing connections, look up names, start programs or workers, or use
  fetch or `http(s).request`.
- MUST load engine code only through `bridge/engine-access.mjs` and only from `ALLOWED_ENGINE_MODULES`.
  MUST NOT reach `FORBIDDEN_ENGINE_FILES` (`src/intel/gateway.mjs`, `engine/adapters/*`, `engine/f4/*`,
  `engine/isolation.mjs`, `engine/run.mjs`), directly or through another module. A new engine module added to the allowlist
  (for example `src/connector/*`) must pass the import-graph test (`bridge-isolation.test.ts`).
- MUST NOT change any engine file, and MUST NOT write outside its data folder (`AI-Collector-data/` next to the repository, or `--data <dir>`).
- Timeouts: request 5 s, headers 5 s, body 2 s, keep-alive 2 s. At most 32 connections and 50 headers.
  At most 4 POST bodies are handled at once; more get `429 busy`.

## 2. The gate (every request, in this order)
| # | Rule | Refusal | CORS headers on refusal |
| --- | --- | --- | --- |
| 1 | `Host` is exactly `127.0.0.1:<port>` or `localhost:<port>` | 403 `forbidden` | no |
| 2 | `Origin` is exactly `http://localhost:8080` | 403 `forbidden` | no |
| 3 | No `?` or `#` in the URL | 400 `invalid-input` | yes |
| 4 | The path matches a key of `ROUTES` exactly (case, slashes, encoding) | 404 `not-found` | yes |
| 5 | `OPTIONS`: `Access-Control-Request-Method` must equal the route's method. Then 204 with `Allow-Methods` = that method, `Allow-Headers` = `x-ai-collector-client` (+ `content-type` for POST), `Max-Age: 600` | 404 `not-found` | yes |
| 6 | `X-AI-Collector-Client: app` is present | 403 `forbidden` | no |
| 7 | A GET route takes no body | 413 `too-large` | yes |
| 8 | The method equals the route's method | 405 `method-not-allowed` + `Allow` | yes |

**Gate rules:**
- The origin is fixed. It MUST NOT become configurable, a list, a pattern, or `*`.
- A route exists only if it is in `ROUTES`, with exactly one method, and is listed in `GET /status` `offers`.

## 3. POST bodies
- **Content-Type:** must be `application/json`, optionally with `; charset=utf-8`. Otherwise **415** `unsupported-media`.
- **Length:** `Content-Length` is required. Without it, or with `Transfer-Encoding`, the answer is **411** `length-required`.
- **Size:** 64 KB and 20,000 values by default, and 1 MB and 250,000 values for `LARGE_BODY_ROUTES` (`/analyze/leads`, `/analyze/performance`, `/recommend`, `/report`, `/plan/audience`, `/projects/items/save`). Over the limit, the answer is **413** `too-large`.
- **Content:** the body must be valid UTF-8 and parse to a JSON object (not an array or null), with depth ≤ 32 and none of the keys `__proto__`, `constructor` or `prototype`. Otherwise **400** `invalid-input`. A body that arrives too slowly gets **408** `timeout`.
- **Connection:** a refused body closes the connection (`Connection: close`). The answer is sent at once. The connection then closes when the rest of the body has arrived (it is thrown away), or after 2 s, so a client that is still sending does not lose the answer.
- **Unknown fields:** routes with fixed fields refuse them with 400 `invalid-input`, with `details` like `unknown field: x`.

## 4. Every response
- **Security headers (always, including refusals):**
  - `Content-Type: application/json; charset=utf-8`
  - `Cache-Control: no-store`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: no-referrer`
  - `Cross-Origin-Resource-Policy: same-site`
  - `X-Frame-Options: DENY`
  - `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`
  - **`x-ai-collector-live: false`**
- **CORS headers (only when the Host and Origin checks passed):**
  - `Access-Control-Allow-Origin: http://localhost:8080`
  - `Vary: Origin`
  - `Access-Control-Expose-Headers` for the `x-ai-collector-*` headers
- **After the gate:** `x-ai-collector-stage` (approved stage), `x-ai-collector-engine` (commit) and `x-ai-collector-bridge` (protocol `1`).
- **Success** is 200 with a JSON object. **Errors** use one envelope:
  `{ "error": { "code": string, "message": string, "details"?: string[], "reason"?: "privacy" } }`.
- **Masking:** before an engine message or detail is sent, e-mail addresses become `[email]` and runs of 10 or more digits become `[number]`. Each message is cut to 300 characters, and there are at most 50 details. A refused body is never echoed back.
- **Never live:** no answer ever carries `live: true`.

## 5. Error codes
| Status | code | When |
| --- | --- | --- |
| 400 | `invalid-input` | Bad body, an engine refusal (IntelError), or a store refusal (StoreError) |
| 400 | `invalid-input` + `reason: "privacy"` | The privacy guard refused personal data or a secret (engine or store). The status and code stay the same, so older clients still work |
| 403 | `forbidden` | Host, Origin or client header (no CORS headers) |
| 403 | `not-approved` | Connector: a run without the hash of the text just previewed (CORS headers present, so the app can show it) |
| 404 | `not-found` | Unknown path, or an unknown validator type |
| 405 | `method-not-allowed` | Wrong method |
| 408 / 411 / 413 / 415 | `timeout` / `length-required` / `too-large` / `unsupported-media` | Body rules |
| 423 | `locked` | The action needs a stage above the approved stage (today: `POST /research`, and any live AI call) |
| 429 | `busy` | More than 4 bodies in progress at once, or a connector call already running |
| 429 | `cap-reached` | Connector: a daily or per-call spending cap would be passed (the engine enforces it) |
| 500 | `internal` | Unexpected. The message is fixed and shows no detail |
| 503 | `store-unavailable` | The store is closed (damaged file, broken audit chain). Message: `The local store is closed: <reason>` |

**Privacy refusal rule:** a privacy refusal MUST be 400 `invalid-input` with `reason: "privacy"`. Other refusals MUST NOT carry `reason`.

## 6. Routes
### Engine facts (GET, no body)
| Path | 200 body |
| --- | --- |
| `/status` | `bridgeProtocol: 1`, `bridge`, `engineCommit`, `engineBranch`, `approvedStage`, `lockedStages` (every stage above approved; today `[2,3,4,5]`), `pageReading: false`, `contracts`, `permissions` (all false), `liveProviders: 0`, `live: false`, `agents`, `offers` (every route), `readAt`, `note` |
| `/agents` | `roles`, `registryProblems`, `permissions` |
| `/tasks` | `tasks` |
| `/skills` | `foundationSkills`, `roleSkills` |

### Checkers
- `POST /validate/:type`. `:type` is one of `research-input`, `research-output`, `audience-plan`, `competitor-input`, `lead-input`.
- 200 body: `{ type, engineFunction, ok, errors[] (masked, ≤50), errorCount, truncated }`.
- An invalid item is still 200, with `ok: false`.

### Analyzers (POST)
Success body: `{ engineFunction, live: false, result }`. An engine refusal is 400.

| Path | Body | result.type |
| --- | --- | --- |
| `/analyze/performance` | `{ csv }` or `{ rows }` (exactly one), plus `targetCost?` > 0 | `ai-collector-app-performance-view` v1 |
| `/analyze/leads` | `{ leads, spend?, minSample? }` or `{ csv, spend?, minSample? }` | `ai-collector-lead-quality` v1 |
| `/analyze/competitors` | competitor input | `ai-collector-competitor-analysis` v1 |
| `/plan/audience` | `{ research, targetCost?, maxAdSets? }` | `ai-collector-meta-audience-plan` v1 |
| `/recommend` | `{ plan?, adRows?, leadQuality?, targetCost? }` | `ai-collector-campaign-recommendations` v1 |
| `/report` | `{ parts, title? (≤200) }` | `ai-collector-report` v1 |
| `/research` | research input | **never 200**: 400 when invalid, otherwise **423 `locked`** |
| `/orchestrator/simulate` | `{ task }` only, one of the engine's TASKS | `{ decision, reasons, live: false, published: false, … }`. `decision` is one of `blocked`, `owner-review`, `ready-for-owner-review`, and never "approved" |

### Store (owner's local project store)
**Rules for every store route:**
- When the store is closed, the answer is 503, except GET `/store/backups` and POST `/store/restore`: a verified backup can be listed and restored while the store is closed (the closed file is kept, unopened, as the safety copy; the reply says `whileClosed: true`).
- Ids are UUIDs.
- Text fields are trimmed and limited in length.
- Personal data in names or titles is refused (400 `invalid-input`, `reason: "privacy"`).

| Method, path | Body | 200 body | Audit record |
| --- | --- | --- | --- |
| GET `/store/status` | – | `{ available, file, schemaVersion, integrity, audit: { ok, … }, projects, note }`, or `{ available: false, reason, file }` | none |
| GET `/projects` | – | `{ projects: [{ id, name, createdAt, archived }] }` | none |
| GET `/audit` | – | `{ chain: { ok, … }, records: [{ seq, at, actor, action, projectId, detail, hash }] }` (newest first, ≤200) | none |
| POST `/projects/create` | `{ name }` (1–120) | `{ project }` | `project.create` |
| POST `/projects/items` | `{ projectId }` | `{ items: [{ id, kind, title, type, createdAt, result }] }` (newest first) | none |
| POST `/projects/items/save` | `{ projectId, title (1–200), result }`. `result` must be a known engine format at its version (or an app view in `APP_VIEWS`), and must not have `live: true` | `{ item: { id, title, type } }` | `item.save` |
| POST `/approvals/record` | `{ projectId?, action (/^[a-z][a-z0-9.-]{1,79}$/), text (1–2000), limits?, decision: approve or refuse }` | `{ approval: { id, decision }, note }`. Recorded only: nothing is executed | `approval.approve` or `approval.refuse` |
| POST `/approvals/list` | `{ projectId? }` | `{ approvals: [{ id, projectId, action, textHash, limits, decision, decidedAt, usedAt }] }` | none |
| POST `/store/backup` | `{}` | `{ backup: { file, folder } }` | `store.backup` |

**Approvals:** they are used only inside the engine (`useApproval`), and only once, for the exact action, text and limits. A refusal can never be used. No bridge route uses an approval to carry out an action.

### Extensions in progress (they must meet §2–§5 and §7)
| Owner | Method, path | Body | 200 body | Audit record |
| --- | --- | --- | --- | --- |
| App interface | POST `/projects/archive` / `/projects/restore` | `{ projectId }` | `{ project }` | `project.archive` / `project.restore` |
| App interface | GET `/store/backups` | – | `{ backups: [{ file, bytes, createdAt, safetyCopy }] }` (≤100, newest first) | none |
| App interface | POST `/store/restore` | `{ file }`, which must match a listed backup name | `{ restored, safetyCopy }` | `store.restore`, written into the restored file |
| Marketing Intelligence | GET `/connector/status` | – | `{ engineFunction, live: false, result: { provider, caps, spentToday, keyHeld: false, … } }` | none |
| Marketing Intelligence | POST `/connector/preview` | `{ prompt }` | `{ engineFunction, live: false, result: { text (masked), model, estimate, caps, hash } }` | none |
| Marketing Intelligence | POST `/connector/run` | `{ prompt, approvedHash }` (64 hex) | `{ engineFunction, live: false, result }` (simulated reply; nothing spent) | `connector.run` |

**Restore rules:**
- The backup is checked (`openChecked`) on a copy, never on the original.
- A safety copy of the current store is made first.
- On any failure, the current store comes back.
- Records written after the chosen backup stay in the safety copy (they are not in the restored live file).

**Connector rules:**
- The mock provider only. No route chooses a provider, accepts a key or switches anything live.
- A live provider request MUST be 423 `locked` while `approvedStage` < 2. The bridge maps the engine's lock message to 423.
- A run MUST name the exact hash of the previewed, masked text (403 `not-approved` otherwise). The approval is **single-use** and expires after **10 minutes**: a preview opens it, the run that starts uses it up (also when that run then fails), and a replay is 403. A hash for a different text is 403 and uses nothing up. At most 20 approvals are open; the oldest goes first.
- Personal data in a prompt is **masked**, not refused. The preview shows the owner exactly what would be sent.
- Spending caps are enforced in the engine (429 `cap-reached`). The spending book is saved in the local store, so the caps hold after a restart (and a restore never lowers it). While the store is closed the connector sends nothing (503 `store-unavailable`) and `spentTodayUsd` is `null`.
- The app screen `/connector` (AI connector, test) uses exactly these three routes through the one bridge client (preview, approve, run with the stand-in, spending). It shows the live lock and refuses any answer that says live, a held key or real money spent. No route was added.
- Every run that starts writes one `connector.run` audit record (provider, model, outcome, cost, tokens, the first 16 letters of the hash; never the text). A preview writes none.

## 7. Audit behaviour
- The audit table is append-only (database triggers) and hash-chained (sha256 over canonical JSON, `prev_hash` → `hash`).
- Every successful store write adds exactly one record. Reads add none. A refused write adds none.
- Details are masked (`redact`) before they are stored.
- When the store opens, it checks the schema version (a newer one is refused), integrity and the chain. If any fails, the store stays closed (503), and the rest of the bridge keeps working. A 0-byte database file keeps the store closed when backups exist; without backups it opens as a new store and `/store/status` carries a `warning`.
- The chain detects changes made through the app. It cannot stop someone with access to the computer from replacing the whole file.

## 8. Running the contract tests
```
node --test contract/bridge-contract.check.mjs                                   # this clone
$env:BRIDGE_APP='C:\path\to\AI-Collector\apps\web'; node --test contract/bridge-contract.check.mjs   # another clone
```
**What the run does:**
- It starts that clone's own bridge on a free port with a temporary data folder. Nothing is installed or sent anywhere.
- Extension tests run only when their route is in `ROUTES`.
- `CONTRACT_STRICT=1` also requires `reason: "privacy"` on privacy refusals. That rule is required after the merge.
