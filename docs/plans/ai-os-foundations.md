# AI Hub and AI Operating System: foundations (2026-12-13)

**Status: first foundation built, offline only.** Later work is in `src/hub/`; see the
[AI hub architecture](../hub/ARCHITECTURE.md).
Nothing here starts an agent, calls an AI, spends money, or unlocks Stage 2 (`approvedStage` stays 1).

## 1. What exists today (checked in the code, 2026-12-13)

| Layer | What exists | Real or catalogue |
| --- | --- | --- |
| Engine roles (`src/orchestration/registry.mjs`) | 14 roles: 11 have a runner, 3 are the platform (`chief-orchestrator`, `security-privacy`, `code-review`) | Real; all 11 runners are marketing-flavoured |
| Engine tasks (`TASKS`) | 3: `audience-plan` (9 roles), `lead-review` (3), `performance-report` (2) | Real |
| Engine orchestrator (`orchestrator.mjs`) | `plan()` orders roles by `needs`/`after`; `pickInputs()` gives each role only what it may see; review loop (max 2 rounds); a block beats a pass; nothing is ever auto-approved; a live runner needs `approve() === true` for that exact task and order; privacy scan always last | Real, offline with stand-in runners |
| Engine security | `LOCKED` permissions (web, spend, publish, external all off) for every role; `checkRegistry()` rejects wider ones | Real |
| Foundation docs (`docs/foundation/agents`, `skills`) | 10 agent briefs and 8 skills, used by 8 of the roles | Documents only |
| Bridge (`bridge/`, in the app repo) | Read routes `/agents`, `/tasks`, `/skills`, `/status`; analyse routes and store routes behind the origin and header gate; `offline-runner.mjs`; an allowlist of engine modules checked by `bridge-isolation.test.ts` | Real |
| App catalogue (`src/core/agents.ts`) | 43 profiles in 6 app departments (orchestration, executive, marketing, research, creative, finance). 14 map to an engine role, 3 to a foundation brief, 17 to a global agent, 9 are new definitions. `isRunnable()` is true only for the 14 engine-role profiles. (The older consolidation plan says 95; the file has 43.) | Catalogue, read-only |
| App domains (`src/core/domains.ts`) | 4 domains (marketing, business, creative, research) | Configuration |
| App orchestrator (`src/core/orchestrator.ts`) | Suggests a team for display and maps an objective to an engine task; its own copy of review rules is still there (see `orchestrator-consolidation.md`) | Display only |

**Reading:** the AI Hub is mostly there as a read-only catalogue. Only marketing-flavoured roles run.
The two gaps were (a) no engine-side answer to "which department owns this agent and can it run",
so the app and the engine could disagree, and (b) no department view over the six platform areas the
roadmap names.

## 2. What is missing for the AI Operating System

The AI OS is one platform where a project's work is planned and checked across departments:
marketing, creative, strategy, writing, video, media generation.

| Missing piece | Needed for | Blocked by |
| --- | --- | --- |
| A single engine answer for department, profile and "can it run" | Hub honesty; one source of truth | Nothing: built now (section 3) |
| Cross-department view of a task | OS: see which departments a task touches | Nothing: built now |
| Task definitions for the other departments (creative, video, media) | Real cross-department work | An engine role per step, one department at a time |
| Roles for the other departments | Running them | Foundation brief + role + fake-runner tests per role |
| Bridge route to serve the map | The app showing it | An entry on the bridge allowlist, and a route |
| App page reading the map | Hub UI | App owner; replaces the app's own `isRunnable` copy |
| Provider adapter (AI Connector) | Any live agent; media generation | Roadmap row 10: key, spending cap, owner approval |
| Per-project workflow state (which step is done) | Multi-step projects | Store design; after the above |

**Not to build:** a second planner. Departments are a map over the engine's `plan()`; they add no
ordering, review or approval logic of their own.

## 3. What was built (smallest real foundation)

`src/orchestration/departments.mjs` in the engine, plus `tests/departments.test.mjs`.

- **6 departments**, in build order: marketing, strategy, writing, creative, video, media-generation.
- **26 profiles**. Each names the engine role that runs it, or `null` with a written reason.
  Profile ids match the app catalogue ids where the app has the same profile, so a later parity test can compare them.
- **`runnable` is derived, never typed in.** A profile is runnable only if its role exists in `ROLES`
  and `runner === true`. If a role stops being a runner, its profile stops being runnable (tested).
- **Department status** is derived: `built`, `partial` or `catalogue`.
- **Functions:** `catalogue()`, `describeDepartment(id)`, `describeProfile(id)`, `describeTask(task)`,
  `checkDepartments()`.
- **`describeTask`** returns the engine's own `plan(task)` order with each step labelled by department and
  profile. It reads the planner; it does not plan. Test: same order as `plan()` for all 3 tasks.
- **Permissions:** profiles cannot set their own; every profile reports a copy of `LOCKED`.
- **`checkDepartments()`** catches: duplicate profile, unknown department or role, a role used twice, a profile
  pointing at a role no agent runs, a runnable role owned by no department, a task using an unowned role,
  a not-runnable profile with no reason, a department with no profiles.
- **Source guard test:** the module may not contain retry, review, resolve, `await`, `fetch`, file or process
  access, and it must import `plan` from the orchestrator.

### Result of the map

| Department | Profiles | Runnable | Status | What runs |
| --- | --- | --- | --- | --- |
| Marketing | 8 | 6 | partial | intake, market research, competitor analysis, Meta audience, lead quality, reporting |
| Strategic Thinking | 6 | 3 | partial | campaign strategy, challenge, data analysis |
| Writing Studio | 4 | 2 | partial | copywriter, quality review |
| Creative | 3 | 0 | catalogue | nothing |
| Video and Editing | 3 | 0 | catalogue | nothing |
| AI Image and Video Generation | 2 | 0 | catalogue (blocked on the AI Connector) | nothing |

All 3 existing tasks span departments: `audience-plan` touches marketing, strategy and writing;
`lead-review` touches marketing and strategy; `performance-report` touches marketing and strategy.

## 4. How it fits the existing pattern

- **Engine** stays the decider (planning, review loop, conflict rule, privacy verdict).
- **Approval gate** unchanged: live runners need `approve() === true` per task and order.
- **Bridge** will serve the map read-only, like `/agents`. Nothing in the bridge was edited here.
- **App** shows the map and the reason for each not-runnable profile; it should drop its own `isRunnable` copy.
- **Ad rule (CLAUDE.md section 8):** no profile can publish, change or spend; permissions stay `LOCKED`.

## 5. Next milestone tasks

| # | Task | Owner | Done when |
| --- | --- | --- | --- |
| 1 | Add `src/orchestration/departments.mjs` to the bridge allowlist and a read-only `GET /departments` (returns `catalogue()`); extend `bridge-isolation.test.ts` | Bridge session | Route test equals `catalogue()`; import-graph test green |
| 2 | App parity test: every app profile id that exists in the engine map has the same department and the same runnable value | App session | Test green; mismatches listed, not hidden |
| 3 | App Hub page reads `/departments` in engine mode, shows the reason for each catalogue profile; demo mode stays labelled | App session | No decision computed in the browser |
| 4 | Retire the app's own `isRunnable` and department logic (consolidation step 5) | App session | App file has no runnable rule |
| 5 | First new department role, offline: **Writing** `script-writer` (foundation brief, role, `TASKS` entry `script-draft`, fake-runner tests, reviewed by the existing `qa` role) | Engine session | New task in `plan()`; profile turns `runnable` without editing a flag |
| 6 | Workflow state per project: which step of a task is done, saved through the existing store with the audit chain | Engine + bridge | Restart keeps state; tamper test refuses |
| 7 | Second department role: Strategy `business-strategy` | Engine session | As task 5 |
| 8 | Creative and Video roles, offline templates only (no AI) | Engine session | As task 5 |
| 9 | Media generation: only after the AI Connector (row 10) has mock-only tests, then owner choice of provider, key and cap | Owner decision | Never before the owner approves |

Rule for every new department role: foundation brief first, then role with `needs`, then a task, then
fake-runner tests, then privacy scan. The profile's `runnable` flips by itself when the role exists.

## 6. Limits

- The map is by design in the engine only; the app and bridge do not use it yet.
- Profiles are a smaller list (26) than the app's 43 on purpose: the engine lists what it can name and test.
  Profiles that exist only in the app (finance, many marketing specialists) are not in the engine map yet.
- The app's Arabic names are not in the engine; the app owns display text.
- No department has a live agent. Nothing was run against any AI.
