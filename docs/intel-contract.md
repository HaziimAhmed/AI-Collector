# Marketing Intelligence: shared data contract (version 1)

Code: `src/intel/`. Tests: `tests/intel-*.test.mjs`. Every module reads and writes
plain objects checked by `src/intel/contract.mjs`. No module uses the network, an
AI service, the Meta Ads connector or the disk.

## Labels (every finding has exactly one)

| Label | Allowed only when |
| --- | --- |
| Verified Fact | At least one listed source (public page, Ads Manager, official Meta page, or the owner's brief) |
| Platform-Verified Option | A Meta targeting option, marked `verified`. An interest or behavior needs an Ads Manager source (seen by the owner, country = a target country). Location, language, demographic, custom or lookalike options need an official Meta page or Ads Manager |
| Research-Based Inference | At least one public source (public web, ad library or official Meta page). The brief alone is not enough |
| Unverified Assumption | Always allowed. Everything that fails a rule above is turned into this, with a `downgraded` note and low confidence |

Mapping from the foundation labels (`docs/foundation/rules.md`), never stronger:
Your information → Verified Fact (source: the brief); Verified targeting option →
Platform-Verified Option; Research finding → Research-Based Inference; AI hypothesis
and Needs testing → Unverified Assumption. Without a matching source the result is
an Unverified Assumption (`fromLegacyPoint`).

## Rules enforced in code

- A number or statistic (`63%`, `2.5 million`) is allowed only in a Verified Fact
  with a source; otherwise the finding is rejected and listed in `rejected`.
- A Meta option that no source proves stays `to-verify-in-ads-manager`. It is a
  search idea for the owner, not an option that exists.
- Sensitive traits (religion, ethnicity, health, politics, sexual orientation and
  similar) are rejected. E-mail addresses and phone-like numbers are removed.
- A web address that is not in the sources list is replaced by `[link removed]`.
- Sources have an id, kind, title, publisher, address and a retrieval time that
  must not be in the future.
- `overall.confidence` cannot exceed a cap set by the share of unverified findings
  (over 50% → low, over 25% → medium).
- A possible restricted ad category (housing, credit, employment, politics) gives a
  warning. The system does not decide legal questions.
- Test recommendations are always Unverified Assumptions and `requiresOwnerApproval: true`.

## Stage 2 input and output

Input: `{ product, objective, market, geography[], context? }`. Unknown fields,
empty text and personal data are refused. `briefToResearchInput(brief)` builds it
from the saved project brief.

Output `ai-collector-audience-research` v1: `marketOverview { summary, findings }`,
`segments`, `painPoints`, `motivations`, `interestsBehaviours`, `metaTargetingOptions`,
`exclusions`, `sources`, `testingRecommendations`, `overall { confidence, rationale }`,
plus `rejected`, `warnings`, `generatedAt`, `input`.
`runAudienceResearch(input, provider)` calls `provider(copyOfInput)`; the provider
is a stand-in in tests and, later, the locked F4 engine. Unknown or badly shaped
answers throw one `IntelError` listing every problem.

## Phase 3: Meta Audience Intelligence and Competitor Analysis

`proposeAudienceTests(research, { targetCost?, maxAdSets? })` (`meta-tests.mjs`)
turns each segment into an ad-set **proposal**: its options (with label and
verified / to-verify status), shared exclusions, one changed variable (the
audience), blockers (every unverified option, or no option linked), and a stop
rule built from `LIMITS` in `src/modules/ads/rules.js` when the owner gives a
target cost. Ad sets with more than half of their options in common are flagged.
Every proposal has `status: "proposal"` and `ownerApproval: null`. Nothing is
created in Meta.

`analyzeCompetitors({ competitors, sources, ownThemes })` (`competitors.mjs`)
only organises observations someone supplied with a source (Ad Library, public
page, owner). No competitors in means an empty result with a warning. A number
without a Verified Fact and source is rejected. An unsourced "inference" or a
competitor "Platform-Verified Option" becomes an Unverified Assumption and is not
used for themes. "Unclaimed theme" means only "not seen in the sample".

## Phase 4: Lead Quality and Campaign Recommendations

`analyzeLeadQuality({ leads, spend?, minSample? })` (`leads.mjs`): anonymous
records only (opaque id, ad set, date, budget fit, timeline, outcome). Extra
fields, e-mails and phone-like text are refused. Per ad set: qualified rate with
a 95% Wilson interval, cost per qualified lead if spend is given, and a verdict
(`above-average`, `below-average`, `unclear`, `not-enough-data`; default minimum
30 decided leads).

`buildRecommendations({ plan?, adRows?, leadQuality?, targetCost? })`
(`recommend.mjs`): uses the existing `suggest` and `warnings` rules for Keep / Fix
/ Stop / Wait, adjusts them with lead quality (cheap but poor leads → Fix;
expensive but good leads → Fix, not Stop), adds "verify option", "test next" and
"collect data" items. Each item is advice (`isAdvice`, `requiresOwnerApproval`,
`ownerApproval: null`, label Unverified Assumption, confidence at most medium).

## Phase 5: Reports and pipeline

`buildReport(parts)` (`report.mjs`) returns `{ markdown, missingSections, ... }`
with 12 sections; a missing part says "Not available" and why. Links outside the
sources list and personal data are removed. `runPipeline(parts)` (`pipeline.mjs`)
runs research → plan → competitors → lead quality → recommendations → report. A
failing stage is recorded in `errors` (with e-mail-like text removed); stages that
do not depend on it still run. Reports are returned, never saved.

## Phase 6: security and privacy checks (`tests/intel-security.test.mjs`)

- `src/intel/` has no network, disk-write, process or dynamic-code call, and
  imports only itself, `engine/guard.mjs` and the ads rules.
- `approvedStage` stays 1; no intel file mentions keys or stages.
- No secret-shaped text in intel code, fixtures or the new docs.
- Hostile input (prototype keys, oversized text, circular data, a provider that
  never answers: `timeoutMs`, default 120 s) is refused with a clear error.
- Instructions hidden in research text change no label, confidence or approval.
- Lead records cannot hold names or contact details.

## Known limits

- The sensitive-trait list and the special-category warning are English keyword
  lists. They miss other languages and indirect wording. They help; they are not
  a legal check.
- A number check looks for digits in claims. A figure written in words slips
  through; labels still apply.
- The system cannot tell whether a stand-in source is real. A real source is
  proven only by a run that actually read it (locked F4 Stage 2) and by the owner
  checking Ads Manager.
- Lead "qualified" is the owner's definition; answers are self-reported.
- No page or command-line yet: the modules are code with tests.
- Arabic text in reports is passed through but not translated.
