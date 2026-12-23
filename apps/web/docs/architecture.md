# AI-Collector app: architecture and backend plan

Written 2026-12-11; section 1a added 2026-12-12 (App–Bridge–Engine integration).
This describes what exists today and what a backend must add before anything can
be connected for real. Nothing here runs on a server: the bridge is a local
program on the owner's computer.

## 1. Today: everything runs in the browser

```
Browser
 ├─ React screens (src/pages)
 ├─ API (src/api)                      demo: MockApi · engine mode: EngineApi → bridge
 └─ Local core (src/core)              projects, permissions, agents, skills, labs
     └─ localStorage, key prefix aic.core.v1:u:<user>:p:<project>:<collection>
```

- **One generic workspace, configured per domain.** `core/domains.ts` holds eight
  domain configs (marketing, business, technology, creative, research, learning,
  cybersecurity, trading education). Each names a director agent, departments,
  templates and a safety rule. There is no separate app per domain.
- **One orchestrator: the engine's.** Every decision (review loop, a block beats a
  pass, conflicts, privacy verdict) is made by the engine's `run()`. The app's
  `core/orchestrator.ts` keeps only the safety screen, a catalogue team suggestion
  and the objective-to-task mapping. Only the 14 agents with an engine role are
  runnable; the other 81 profiles are catalogue entries ("Not runnable yet").
- **One permission system.** `core/permissions.ts`. Six levels; three of them
  (connect external service, access external data, publish or deploy) are
  "backend levels" and are never granted in the browser. Agents cannot grant
  themselves permissions. Finance and trading agents can never go beyond read and
  sandbox execution.
- **One status list** for integrations and **one status flow** for skills.
- **The sandbox** for lessons: a sandboxed iframe (no same-origin) whose
  Content-Security-Policy blocks all network requests, running a Web Worker built
  from a blob with network functions removed, terminated after 2 seconds.
- **PWA:** `public/sw.js` caches the app shell only. It never caches project data
  or anything from another origin.

## 1a. Engine mode: the local bridge (2026-12-12)

```
Browser (http://localhost:8080, VITE_API_MODE=http)
 └─ EngineApi (src/api/bridge/engineApi.ts) → bridgeClient.ts (the one client)
        │  HTTP on 127.0.0.1:8787 only; Origin http://localhost:8080 only; no keys
        ▼
Bridge (apps/web/bridge, Node, no packages; outbound network blocked)
 ├─ engine facts, checkers, analyzers   engine modules on an allowlist
 ├─ /orchestrator/simulate              engine run() + bridge/offline-runner.mjs
 ├─ /research                           always 423 (Stage 2 locked)
 └─ local project store                 engine src/store/store.mjs (node:sqlite)
        ▼
AI-Collector-data/collector.db          outside both code folders; backups/ beside it
```

- **33 bridge routes** (9 GET, 24 POST). Each passes the same gate: origin, client
  header, method, JSON content type, size (64 KB; 1 MB for exports and saves),
  rate limit, no query strings.
- **Engine mode never shows demo data.** Marketing screens read the newest saved
  result of each kind in the chosen engine project; with no project or nothing
  saved, the screen says so.
- **Saving is the owner's choice.** Nothing is written until the owner presses
  Save. Only known engine formats are stored; personal data and secrets are
  refused by the engine store.
- **Decisions are records.** "Record approval" stores a fingerprint of the exact
  text; it never executes, publishes, changes or spends anything.
- **Audit:** append-only, hash-chained; a broken chain closes the store (503).
- The browser-only core (section 1) still holds the generic workspace, skills,
  labs and its own approval queue; the engine store holds engine projects.

## 2. What the backend must add

### 2.1 Services

| Service | Job |
| --- | --- |
| Auth | Real accounts (password plus MFA, or a sign-in provider), sessions in HttpOnly cookies |
| API | Everything the local core does today, but enforced on the server |
| Credential vault | Stores OAuth tokens and API keys encrypted (KMS-managed key); the browser never sees them |
| Connector workers | Call outside services with the minimum scopes; rate limits; retries |
| Model gateway | The only place AI provider keys live; routes per the model router; logs cost |
| Job runner | Long-running workflows and agent runs with human checkpoints |
| Audit log | Append-only, tamper-evident (hash chain) |

### 2.2 Proposed database tables

| Table | Key columns |
| --- | --- |
| users | id, email, display_name, created_at, mfa_enabled |
| memberships | user_id, project_id, role (owner, editor, viewer) |
| projects | id, owner_id, name, domain, created_at (each starts empty) |
| knowledge_items | id, project_id, title, kind, evidence_label, source_url, checked_on, content |
| conversations, messages | id, project_id, user_id, provider, model, role, text, simulated |
| tasks, runs | id, project_id, objective, plan_json, decision, decision_log_json |
| approvals | id, project_id, kind, target, scopes, requested_by, status, decided_by, decided_at |
| connections | id, project_id, integration_id, scopes, vault_ref, status, last_tested_at |
| skill_settings | project_id, skill_id, enabled, enabled_by |
| lab_scopes | id, user_id, target, kind, authorisation_note, created_at |
| audit_events | id, at, actor, action, target, outcome, detail, prev_hash, hash |

Row-level security: every query is filtered by `project_id` and membership.

### 2.3 API sketch

```
POST /auth/session                         sign in
GET  /projects  POST /projects             list, create
GET  /projects/:id/knowledge  POST ...     project knowledge
POST /projects/:id/plan  POST .../run      orchestrator (run returns a job id)
GET  /jobs/:id                             job status and checkpoints
POST /approvals  POST /approvals/:id/decision
GET  /integrations  POST /connections      start OAuth (redirects server-side)
GET  /oauth/callback/:provider             server-only; stores tokens in the vault
POST /models/chat                          model gateway; never returns keys
GET  /audit                                read-only
```

### 2.4 OAuth and credentials

1. The owner clicks "Request connection". An approval of kind
   `account-connection` is created with the exact scopes.
2. After the owner approves, the server starts OAuth with PKCE and a `state`
   value. The redirect lands on the server, never the browser app.
3. Tokens go straight into the vault. The database keeps only a reference.
4. The connection stays "Awaiting credentials" until a real test call succeeds;
   only then may it show "Connected", and "Tested" after a recorded test.
5. Meta Ads: reading reports may be connected; any create, change, pause or spend
   needs a separate approval for that exact action, every time.

### 2.5 Sync between devices

Server is the source of truth. The client keeps a cache per project and sends
changes with a version number; conflicts are shown to the owner, never merged
silently. Project data is never put in the service-worker cache.

## 3. Hosting needs and costs (not set up)

- A server or serverless platform, a Postgres database, a KMS for the vault,
  object storage for uploaded files. All have running costs; none is chosen.
- AI providers bill per use (Anthropic and Gemini pages read on 2026-12-11;
  OpenAI pricing unverified). A consumer chat subscription does not include API use.
- Each OAuth app needs its own developer registration and review by the provider.
