# Features: implemented and tested, versus planned

Written on 2026-12-22, updated for the consolidation of 2026-12-23. "Implemented and tested" means
covered by passing tests; results are in the [migration record](../migration/2026-12-23-consolidation.md). Nothing below is live: no AI provider, ad account
or outside service is connected, and Stage 2 is locked (`approvedStage: 1`).

## A. Implemented and tested

### App (React, 24 screens; English and Arabic)
- **Newest screens:**
  - **Campaigns** (`/campaigns`, `campaigns.test.ts`, `campaigns-page.test.tsx`):
    - create a campaign inside a project; choose the platform (Meta, Google Ads, TikTok, LinkedIn, Snapchat) and the objective;
    - set the target market (countries, cities, languages) and the audience (ages, who to reach, interests, notes);
    - **type the daily budget, total spending limit and dates yourself.** There is no default and no global budget; every campaign has its own;
    - a spending summary: days, the most it can spend, and a warning when the limit stops spending before the end date (money is kept in whole piastres/cents);
    - separate stages: draft → review → ask owner → owner approves or rejects → launch;
    - **any edit, at any time, creates a new version and withdraws an earlier review or approval**;
    - an approval covers one exact version only;
    - **Launch is locked**: it is refused and written to the audit log;
    - roles: a viewer cannot edit, an editor cannot approve or delete;
    - names and notes are checked for e-mails, phone numbers and keys.
  - **AI Hub** (`/hub`, `hub-page.test.tsx`): every agent with its department, engine role, connector and honest status, read live from the bridge. It shows 0 real providers connected.
- **Other screens:**
  - **AI connector (test)** (`/connector`): preview, single-use approval, stand-in run, spending; the live lock is always shown.
  - Dashboard, Projects (create, edit, archive, restore), Research (locked below Stage 2), Audience, Competitors, Leads, Performance, Planning, Recommendations, Creative, Engine analysis, Orchestrator (delegation and parallel steps, simulated), Agents, Agent directory, Skills, Integrations catalogue, History, Approvals and audit, Settings, Sign-in (simulated).
  - Demo mode without the bridge; engine mode with it; clear error states; CSV and Markdown export with a formula guard; release privacy scan.

### Bridge (local, 127.0.0.1:8787)
- Gate: host, exact origin `http://localhost:8080`, client header, fixed route list, no query strings. 33 routes, one method each; no outgoing connections.
- Every connector run writes **one hash-chained audit record** (provider, model, outcome, cost, tokens, the first 16 letters of the text's hash; never the text). It is proven on a real process across a restart.

### Engine (Node, no extra packages)
- Marketing intelligence: leads, competitors, ads import (CSV), audience, recommendations, reports.
- Local store: SQLite, a hash-chained audit log, integrity checks, a schema guard, a 0-byte guard, backup and restore.
- AI Connector, mock only: masking, preview, single-use approvals, per-call and per-day caps, and a saved spending book (restart, day rollover and cap ceiling tested).
- **Prepared but locked** (`providers.test.mjs`, run with the network blocked):
  - a provider catalogue (Anthropic with 3 priced models; OpenAI and Gemini listed but unpriced, so they cannot run);
  - model selection and provider switching through `createLiveAdapter()`;
  - Anthropic request and reply mapping;
  - retry on 429 and 5xx with a capped wait (never on 4xx), and a per-minute rate limiter;
  - per-provider, per-model, per-day usage and token accounting (numbers only).
- AI Hub map: 6 departments, 26 profiles (11 runnable on the mock, 15 catalogue-only); the orchestrator has an approval gate.

### Built and tested, not used by the app yet (added 2026-12-23)
- `src/hub`: AI hub with model routing, agents, prompt skills and a tool registry with permission classes. It ends at the mock provider.
- `src/platform`: projects, tasks, publishing permissions, a campaign workflow and a health check on top of the store. Launch is a mock record.
- `src/connectors`: sign-in, encrypted key vault and honest status words for seven outside services, tested against a fake local provider.
- Store format 2, with an automatic, tested upgrade from format 1.

### Production preparation (tested on this computer only)
- `apps/web/deploy/static-server.mjs` (no packages), tested in `production-server.test.ts`:
  - security headers: CSP with the hash of the one inline script, no framing, nosniff, no referrer, permissions policy;
  - links into the app work; real 404s for missing files;
  - path tricks are refused;
  - ports 8080 and 8787 are refused.
- `apps/web/deploy/nginx.conf.example` (HTTPS, HSTS, rate limit, the bridge not exposed) and `apps/web/deploy/DEPLOYMENT.md` (environment variables, DNS, monitoring, backups). **Examples only; nothing was deployed.**
- Dependency audit: 0 known vulnerabilities (`npm audit`, 2026-12-23).

## B. Planned: not implemented, or implemented but not active

| Item | State | Why |
| --- | --- | --- |
| Real AI provider calls | Template only, locked | Needs Stage 2 approval, your key on a server, and an allow-listed host |
| OpenAI and Gemini adapters | Not implemented | No checked price in the engine yet |
| Real sign-in, sessions, multiple users | Not implemented | Needs a hosted backend |
| Campaign launch to any ad platform | Locked; no platform adapter | Needs a backend, your ad account sign-in, and the Meta approval rule per action |
| Campaigns in the SQLite store | Not implemented | Campaigns are kept in this browser's local storage, per project |
| OAuth and token storage for Google, Meta, CRM | Specified only (`CONNECTOR-SPECS.md`) | Needs a backend and your accounts |
| Off-machine backups, monitoring, error reports | Specified only (`apps/web/deploy/DEPLOYMENT.md`) | Needs your storage and hosting accounts |
| Hosting, domain, HTTPS | Example config only | Needs a server and a domain |
| A merged single research route | Not done | Three research routes still exist; all locked below Stage 2 |
