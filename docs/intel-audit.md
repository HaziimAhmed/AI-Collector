# Audit of existing components (2026-12-11)

Written before building the Marketing Intelligence System (`src/intel/`). It lists
what already exists, what the new modules reuse, and what is missing.
Baseline: `node --test` gave 127 tests, 126 pass, 0 fail, 1 skipped (a Stage 2 test
that is skipped while Stage 2 is locked).

## 1. What exists

| Area | Where | What it does | Reuse |
| --- | --- | --- | --- |
| Foundation rules | `docs/foundation/rules.md`, `formats.md`, `workflow.md` | Five labels, evidence rules, no personal data, no publishing without approval, 11-step agent order | Rules are the source of truth. The new modules enforce them in code. |
| 10 agents, 8 skills | `docs/foundation/agents/`, `skills/` | Instructions only (market, customer, intent, strategy, Meta targeting, copy, planning, challenge, verify, intake) | Unchanged. Never edited (needs owner approval and a test forbids business names there). |
| Agent runner | `engine/` (`run.mjs`, `plan.mjs`, `load.mjs`, `results.mjs`, `guard.mjs`, `limits.mjs`, `estimate.mjs`, `approval.mjs`) | Builds each agent's message, applies limits, asks for typed approval, checks each reply, removes unseen links, strips e-mails and phone numbers | `guard.mjs` (`redact`, `linksIn`, `removeUnseenLinks`) is reused. `results.mjs` evidence checks are mirrored for the new labels. |
| Isolation and F4 | `engine/isolation.mjs`, `workspace.mjs`, `engine/f4/*` | Sandbox, recorder, scanner, spending ledger, stage gate (`approvedStage` is 1) | Not touched. The new code makes no network call and cannot start any stage. |
| Brief | `src/modules/audience/answers.js` | The project brief: 12 fields, tidy and check, save/open file | The new research input is built from a brief by `briefToResearchInput`. |
| Ads reader | `src/modules/ads/` (`report.js`, `metrics.js`, `rules.js`) | Reads an Ads Manager CSV; cost per result, click rate, frequency; Keep / Fix / Stop / Wait rules | `adMetrics`, `suggest`, `warnings`, `LIMITS` are reused by test proposals, lead quality and recommendations. |
| Pages and server | `server.js`, `src/index.html`, `src/shared/*`, `src/modules/*/index.html` | Local pages, Arabic and English | Unchanged. The new modules have no page yet. |
| Tests | `tests/*.test.mjs` (14 files) | Rules, metrics, brief, engine, injection, outbound, capture, sandbox, F4 stage 0 | Style (node:test, stand-ins only) is followed. |
| Synthetic briefs | `engine/synthetic/brief-a/b/c.json` | Made-up businesses with fingerprints | Used as the base for the new synthetic inputs. |

## 2. Gaps found

1. **Two label vocabularies.** The foundation has five labels (Your information,
   Verified targeting option, Research finding, AI hypothesis, Needs testing). The
   new work asks for four (Verified Fact, Platform-Verified Option,
   Research-Based Inference, Unverified Assumption). The foundation is not changed
   (owner approval needed). `src/intel/contract.mjs` holds an explicit, tested mapping
   (see `docs/intel-contract.md`).
2. **No structured output.** Agents return `points` (statement, label, evidence).
   Nothing groups them into segments, pain points, targeting options, sources with
   retrieval time, or testing recommendations.
3. **No source register.** Evidence is a link and date inside each point. There is
   no list of sources with a retrieval timestamp.
4. **No competitor, lead-quality, recommendation or report code.** Only prompts
   (`market-researcher`, `campaign-planner`) describe them.
5. **Stat check is prompt-only.** Nothing in code rejects an invented number.
6. **No integration between the ads reader and research.** Ad results and
   research were never joined.
7. **Minor, pre-existing:** `engine/policy.mjs` comment points to a doc name; the
   `CLAUDE.md` section numbering skips a number (both already on the open list).

## 3. Decisions

- New code lives in `src/intel/`, one file per module, plain JavaScript modules,
  no packages.
- One shared data contract (`contract.mjs`). Modules do not import each other's
  internals; they exchange plain objects that pass `contract.mjs` validators.
- No module calls the internet, an AI service or the Meta Ads connector. Data
  comes in as arguments. Where an AI answer is needed, the caller passes a
  function (stand-in in tests, the engine later).
- Nothing is written to disk by `src/intel/`. A test enforces this.
- Everything proposed carries `requiresOwnerApproval: true`.

## 4. Blockers

- Real research needs the locked F4 Stage 2 (funded API key, owner approval).
  Not attempted. The Stage 2 engine here runs only on stand-in answers.
- The Meta targeting options, competitor facts and statistics can only be
  confirmed by the owner in Ads Manager or the Ad Library. Until then they stay
  "Unverified Assumption".

## Review findings (2026-12-11)

Fixed: key, token and user-folder text is now masked in every error message
(`src/intel/safe.mjs`), and the sensitive-trait word list was widened.

Known limits:

- The research engine checks, repairs and rejects what a **provider function**
  returns. No real provider is connected: using the AI for real research needs the
  locked F4 Stage 2 and a separate approval.
- The sensitive-trait check is a word list. It misses traits written in other
  words or other languages.
- Competitor, lead and ad data must be supplied by the owner; nothing is fetched.
- `nextId` in `contract.mjs` is a counter that lives only in the running program.
  It holds no research data.
