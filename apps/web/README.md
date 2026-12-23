# AI-Collector · web interface

The screens of AI-Collector, the marketing intelligence workspace. It is a
website that runs on your own computer. **Today every number and finding in it is
simulated** (invented demo data), and each simulated block says so with a
yellow **Simulated** label.

- No AI agent runs. No web search, no spending, no publishing, no outside calls.
- No Meta ad is created, changed, paused or paid for. Advice is not approval.
- No API keys, tokens or passwords are stored in this project.
- No real business, customer or campaign data is used.

The engine (the part that does the real work) is in the same repository, in the
`engine/` and `src/` folders at the top. This interface does not change it.

---

## 1. Run it on your computer

You need **Node.js 26 or newer** (check with `node -v`). Run the commands from the
repository's main folder.

1. Open PowerShell in the main folder of the repository.
2. The first time only, install the building blocks:

   ```powershell
   npm run setup
   ```

3. Start the website:

   ```powershell
   npm run dev
   ```

4. Open <http://localhost:8080> in your browser and pick a **demo profile**
   (owner, editor or viewer). This sign-in is simulated: it is **not security**.
5. To stop it, go back to PowerShell and press `Ctrl` + `C`.

### Checks

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Checks the code for type mistakes |
| `npm run test:app` | Runs the app and bridge tests |
| `npm run build` | Builds the finished website into the `dist` folder |
| `npm run check` | Everything, including the engine tests and the end-to-end check |

Some tests compare lists with real files: the engine's `registry.mjs`, its
foundation agents and skills, and the agent files in `~/.claude/agents` when that
folder exists. They only read those files.

---

## 2. What is inside

| Screen | Address | What it shows |
| --- | --- | --- |
| Dashboard | `/` | Summary, spend trend, findings by evidence label, recent runs |
| Research workspace | `/research` | The five-field brief and a simulated research document |
| Audience intelligence | `/audience` | Segments, needs, Meta targeting ideas (all "to verify") |
| Competitor intelligence | `/competitors` | Theme matrix and sourced observations |
| Lead analysis | `/leads` | Qualified rate per ad set with its 95% range |
| Campaign planning | `/planning` | Ad-set test proposals with blockers and stop rules |
| Ads performance | `/performance` | Spend and results, suggestions per ad set |
| AI recommendations | `/recommendations` | Keep / Fix / Stop / Wait / Verify advice |
| Workspace | `/workspace` | Projects (each starts empty), domain workspaces, project knowledge, task log |
| Chief Orchestrator | `/orchestrator` | Splits an objective into tasks, picks agents and skills, independent review, decision record |
| AI assistant | `/assistant` | Chat per project, model router, CSV analysis (no provider connected) |
| Copywriting | `/copywriting` | Template drafts and the copy compliance check (English and Arabic) |
| Coding Academy | `/academy` | Level check, personal path, safe JS lessons, 8 project templates |
| Security lab | `/security-lab` | Defensive learning path, code review of a teaching sample, authorised labs only |
| Trading education | `/trading-lab` | Backtests and paper trading on synthetic or sourced historical data |
| Workflows | `/workflows` | Visual steps, approvals, retries, dry-run log |
| Agents | `/agents` | One directory of about 90 agent profiles in 11 departments, plus the 12 engine cards |
| Skills library | `/skills` | Every skill with source, licence, status and tests; internal skills switch on by the owner |
| Integrations | `/integrations` | Official services by category, honest statuses, "request connection" |
| Approvals and audit | `/audit` | Approval queue (records decisions only), audit log, health |
| History and reports | `/history` | Past runs and their 12-section reports |
| Settings and permissions | `/settings` | Theme, language, connection, permissions, demo states |

- **Languages:** English and Arabic, with full right-to-left layout. Use the
  language button at the top.
- **Themes:** light, dark or follow the computer.
- **Phones and tablets:** the side menu becomes a button at the top left.
- **Demo states:** in Settings > Demo states you can see how screens look while
  loading slowly, with no data, or after an error.

### Evidence labels

The four labels are shown exactly as the engine spells them:
**Verified Fact**, **Platform-Verified Option**, **Research-Based Inference**,
**Unverified Assumption**. In Arabic the translation is added next to the
English label, never instead of it. Every Meta targeting option stays
"To verify in Ads Manager" until the owner checks it there.

### The 12 agents and their engine roles

| Agent in the app | Engine role (`registry.mjs`) |
| --- | --- |
| Chief Orchestrator | `chief-orchestrator` (code, no AI) |
| Market Research | `market-research` |
| Meta Audience Intelligence | `meta-audience` |
| Competitor Analysis | `competitor-analysis` |
| Lead Intelligence | `lead-intelligence` |
| Campaign Strategy | `campaign-strategy` (agent `strategist`) |
| Campaign Planner | `campaign-strategy` (its `also: campaign-planner`) |
| Copywriter | `copywriter` |
| Data Analyst | `data-analyst` |
| Quality Assurance | `qa` (agent `ops-quality-assurance-director`) |
| Security and Privacy | `security-privacy` (code, no AI) |
| Verification | `qa` (its `also: verifier`) |

Every one has web, spend, publish and external permissions **OFF**, as in the engine.

---

## 3. How the code is organised

```
src/
  api/            the data layer: ONE interface, two implementations
    types.ts        types that copy the engine contracts (docs/intel-contract.md)
    client.ts       the interface every screen uses (AiCollectorApi)
    registry.ts     copy of the engine role registry + the 12-agent mapping
    mock/           today's implementation: simulated data, engine rules ported
    http/           tomorrow's implementation: talks to the engine (not active)
    index.ts        picks which implementation to use
  hooks/useApi.ts   one hook per call (screens never call the API directly)
  components/ui/    buttons, cards, tabs… (shadcn/ui style)
  components/common shared pieces: Simulated label, evidence labels, states
  components/layout the side menu and top bar
  core/             the local workspace: projects, permissions, agents, skills,
                    orchestrator, labs, router, integrations (stored in this browser)
  pages/            the screens
  lib/i18n/         English and Arabic text
  test/             automatic tests
```

Built with React, Vite, TypeScript, Tailwind CSS, shadcn/ui-style components
(Radix UI), Recharts for charts and TanStack Query for loading data. This is the
same stack Lovable uses, so Lovable can open the project.

---

## 3a. What is real and what is simulated

| Part | Real today | Simulated or missing |
| --- | --- | --- |
| Sign-in | Profiles and role checks in the screens | No passwords, no real security; anyone with this browser can pick any profile |
| Projects, knowledge, chats, tasks | Stored in this browser, separated per profile and per project | No sync between devices; no backend |
| Permissions | Six levels, owner-only actions, separate approval kinds; agents cannot grant themselves permissions | "Connect", "external data" and "publish" levels need a backend and are never granted |
| Orchestrator | Real planning, dependency order, conflict detection, privacy check, decision log | Agents do not run: their outputs are simulated stand-ins |
| AI assistant | Chat history, model router, local CSV analysis | No provider connected, so no reply is generated |
| Copy check, defensive review, backtest, paper trading, JS lessons, workflow dry run | Run for real in the browser, after the owner enables each skill | Workflow external steps never execute |
| Integrations | Directory with official links (opened and dated) | None connected; "Implemented (mock)" at most |
| Agent and skill catalogue | Names in both languages | Detailed descriptions are English only |
| Installable app (PWA) | Manifest and a service worker that caches the app shell only | Offline use shows the shell; data stays in localStorage |

The backend plan is in [docs/architecture.md](docs/architecture.md).

---

## 4. Connecting the real engine (local bridge)

The engine is a Node.js program. A website in the browser cannot run it
directly, so the app has a small **local bridge** (`bridge/`): a program on
your computer that reads facts from the engine, runs its checkers and analyzers,
runs its orchestrator with offline stand-ins, and keeps your engine projects in a
local file. It never changes the engine's code, never calls an AI provider and never
uses the network. Stage 2 stays locked. Details: [bridge/README.md](bridge/README.md).

To use it:

1. In one terminal: `npm run bridge` (listens on `http://127.0.0.1:8787`).
2. In a second terminal, start the app in engine mode (PowerShell):
   `$env:VITE_API_MODE='http'; $env:VITE_ENGINE_URL='http://127.0.0.1:8787'; npm run dev`,
   then open **http://localhost:8080** (exactly this address). Without these two
   settings the app runs in demo mode, and every screen says so.
   If port 8080 is already taken, `npm run dev` stops with "Port 8080 is in use" instead of
   moving to another port (the bridge only accepts 8080). Close the other program, or run
   `node apps/web/scripts/launch-check.mjs` to see which port is taken.
3. Open **Engine bridge** in the System menu. The header shows "Engine connected · (commit) · Stage 1".

What the bridge offers:

| Address | Engine function |
| --- | --- |
| `GET /status`, `/agents`, `/tasks`, `/skills` | engine facts: stage, roles, task order, skills |
| `POST /validate/:type` | the engine checkers for 5 item types |
| `POST /analyze/performance` | the engine ads module on an Ads Manager CSV export |
| `POST /analyze/leads` | `analyzeLeadQuality` on a lead outcomes file |
| `POST /analyze/competitors` | `analyzeCompetitors` |
| `POST /plan/audience` | `proposeAudienceTests` on an imported research document |
| `POST /recommend`, `POST /report` | `buildRecommendations`, `buildReport` |
| `POST /orchestrator/simulate` | the engine orchestrator on the fixed invented brief (AI roles are placeholders) |
| `POST /research` | always **locked** (423): new research needs Stage 2 |
| `GET /store/status`, `/projects`, `/audit` | your local engine projects, the audit log and its chain check |
| `POST /projects/create`, `/projects/items`, `/projects/items/save` | create a project; list or save results in it |
| `POST /approvals/record`, `/approvals/list` | record your decision on one exact text (a record only, nothing is executed) |
| `POST /store/backup` | copy the store file into `AI-Collector-data/backups/` |

**Use your own data:** open **Engine analysis** (Campaigns menu), load your Ads
Manager CSV export and your lead outcomes file, and the engine gives keep / fix /
stop advice, lead quality per ad set, recommendations and a report you can
download. Remove names, phone numbers and e-mail addresses first (the engine
refuses them). Choose or create an **engine project** at the top of that page;
nothing is saved until you press **Save to the project** on a result. Every
suggestion needs your approval.

**Where your saved results are:** one file, `AI-Collector-data/collector.db`, in
the folder next to the repository folder (outside the code, never in git).
Each project starts empty. The audit log is append-only and hash-chained; the
Audit page shows its chain check and has a backup button.

**In engine mode, the marketing screens read your saved results** in the chosen
project: Dashboard (totals from saved items), Competitors, Leads, Performance,
Recommendations (with "Record approval / refusal"), Planning (the engine plans
from your saved research document) and History (saved reports). With no project
chosen, or nothing saved yet, each screen says so. **Engine mode never shows demo
data.** The Chief Orchestrator runs the matching engine task; objectives the
engine has no task for are "Not runnable yet".

In demo mode, the same screens show labelled demo data or saved engine samples
made from invented inputs.

Rules that stay true after connecting:

- **No secrets in the website.** Anything starting with `VITE_` is visible to
  anyone who opens the page. Provider keys, if ever needed, stay inside the
  engine, behind its approval gates.
- The app only accepts a `localhost` engine address.
- An answer counts as live only if all three hold: the header `x-ai-collector-live: true`,
  `live: true` in the answer, and an approved stage of 2 or more. The bridge
  always says `live: false`, so nothing is labelled live today.
- Meta Ads actions are never done from this website. Each exact ad or budget
  action needs the owner's explicit approval.

If the engine changes a contract, update `src/api/types.ts` first. The type
checker then lists every screen that needs a change.

---

## 5. Using it with Lovable

Lovable imports projects from GitHub. The app is now in the `apps/web` folder of a
larger repository, and it has not been checked whether Lovable can open an app in a
subfolder. Look at its current help page before you try.

Lovable will then be able to read and write this repository's code, so give it
access to this one repository only.
