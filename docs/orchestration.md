# AI-Collector agent team and orchestrator (offline)

**Status (2026-12-11): offline build only.** Nothing runs a live AI agent, searches
the web, calls a paid service or publishes anything. `approvedStage` stays 1.

## 1. Decisions

- No third-party skills or agents were installed. Everything reuses what already
  exists on this machine or in the project.
- Only two components are new: the **chief orchestrator** (`src/orchestration/orchestrator.mjs`)
  and the **security and privacy** check (`src/orchestration/security.mjs`). The
  orchestrator is code, not an AI agent, so its decisions are the same every time.

## 2. Inventory of reused agents

**Project agents** (`docs/foundation/agents/`):

| Agent | Used for |
| --- | --- |
| intake-analyst | restating the brief, listing gaps |
| market-researcher | market research and competitor analysis |
| meta-targeting-specialist | audience proposals (unverified until Ads Manager) |
| strategist | choosing what to test and what to leave out |
| campaign-planner | test structure and success measures |
| challenger | trying to show the plan is wrong |
| copywriter | ad copy for each audience |
| verifier | checking sources and claims |

**Global agents** (`~/.claude/agents/`, read-only use):

| Agent | Used for |
| --- | --- |
| ops-quality-assurance-director | read-only review of copy and facts (reviewer) |
| research-market-data-analyst | numbers and what the data does not support |
| sales-pipeline-analyst | lead quality (in the lead task) |
| ops-performance-analyst | the report |

**Built into Claude Code:** the `code-review` skill is for development use only and
is not part of the runtime team.

The registry (`src/orchestration/registry.mjs`) checks in tests that every referenced
agent file exists.

## 3. Roles and permissions

Every role gets the same locked permissions and cannot set its own:

| Permission | Value |
| --- | --- |
| web search | off |
| spending | off |
| publishing | off |
| external calls | off |

Each role sees only what it declares: the brief, the lead data, or the results of the
roles it depends on. Nothing else, including earlier chats, is passed along.

## 4. Orchestrator capabilities

- **Plans** the order of work for a task (`audience-plan`, `lead-review`,
  `performance-report`). A role never starts before the roles it needs.
- **Checks** each result's type and shape before using it.
- **Retries** a transient error once. A permanent error is recorded; only the steps
  that need it are skipped.
- **Reviews**: a reviewer that asks for changes gets at most two revision rounds,
  then the owner decides.
- **Resolves conflicts**: a block from any reviewer wins over any number of passes.
  Nothing is ever approved automatically.
- **Privacy check** on every output before a decision. Personal data or a secret
  blocks the decision.
- **Reports** the decision, the reasons, every step's status, and always states
  `live: false` and `published: false`.

## 5. Collaboration rules

- Agents do not talk to each other directly. The orchestrator passes results along,
  so each agent's context stays separate.
- "Reviewing each other" means the reviewer roles (challenger, QA, verifier)
  judge another role's result. A reviewer never rewrites; it only returns
  `pass`, `revise` or `block` with issues.
- Conflicts go towards caution: the strongest objection wins, and the owner sees
  every reason.

## 6. Security and privacy boundaries

- The privacy check (`src/orchestration/security.mjs`) scans output text for emails,
  long numbers, keys and folder paths. It is a text scan only and cannot judge meaning.
- The orchestration code imports no file, network, environment or console module,
  and contains no key or stage name. Tests enforce this.
- Research data is not stored. Each run starts empty.

## 7. Known limits

- The runner (the function that actually calls an agent) is a parameter. No real
  runner is connected, so **live agent work is not operational**. Tests use fake
  agents and the real research engine.
- The privacy scan finds only patterns it knows; see `docs/intel-provider-design.md`
  section 10 for the filter's blind spots.
- The agents' own quality depends on their written instructions, which were not
  changed here.

## 8. Requirements before live operation

1. The owner approves connecting a runner to the agents.
2. A provider is chosen and its retention policy is checked (see the provider design).
3. Stage 2 is unlocked in code by a separate owner decision.
4. A funded key, entered by the owner, and a spending limit set in the provider console.
5. Each live run approved by the owner.
