# Phase 7: real research provider, design

**Status (2026-12-11): design and stand-in tests only.** No real service is
connected. `approvedStage` stays 1, so Stage 2 to 5 are locked. Nothing here makes
a network call, spends money or reads a credential.

The code is `src/intel/gateway.mjs`; its tests are `tests/intel-gateway.test.mjs`.
The research engine (`runAudienceResearch`) already accepts any "provider
function". The gateway is the only thing that may sit between it and an outside
service.

## 1. Providers considered

Prices below are only those already recorded in `engine/estimate.mjs` (checked
2026-12-11). Nothing else was researched for this design, so every other fact must
be checked on the vendor's own page before an approval.

| Option | What it is | For | Against | Verdict |
| --- | --- | --- | --- | --- |
| A. Claude Code adapter | `engine/adapters/claude-code.mjs`, already built | Isolation checks, Sandbox tests, approved search lines, cost limits all exist and passed Stage 1 | Heavy program; the account e-mail is added when signed in, so it needs a separate API key; Stage 2 was never run | **Use first**, through the gateway |
| B. Messages API directly, with its web search tool | A small new transport (no packages) | Smaller privacy surface; we control every field | New code to test; same key, billing and retention questions | Later option, same gateway |
| C. A separate search service | Another vendor | None needed yet | Second vendor, second credential, second retention policy | Not recommended |
| D. Meta's own targeting search (Ads Manager, or a read-only API lookup) | The only real source for targeting options | It is the verification source | Needs the owner's Meta access; Meta approval rule applies | Default is the owner checking in Ads Manager; a read-only lookup is a separate, later approval |

Before any approval, the owner must read the chosen vendor's **data retention and
training policy** (what is stored, for how long, who can see it). This design does
not assume the answer.

## 2. Contracts

**In** (`buildOutbound`): exactly five fields: `product`, `objective`, `market`,
`geography`, optional `context`. Nothing else can be added: leads, competitor
data, ad reports and earlier results never reach the provider.

**Transport** (the one function a real service must supply):
`transport({ system, message, limits, signal }) -> { raw, seen, usage }`
- `raw`: plain JSON in the research schema (`docs/intel-contract.md`).
- `seen`: the pages the service really opened, each `{ url, retrievedAt }`.
- `usage`: `{ costUsd, searches, tokens }`, all numbers.

**Out** is `raw` after `checkReturned`, then the normal engine checks.

## 3. Privacy before anything is sent

1. Allow-list of five fields. Unknown fields are rejected.
2. Text containing an e-mail, a long number, a credential or a folder path stops
   the call; it is never edited silently.
3. Size cap of 4,000 characters.
4. The owner sees the exact outgoing text and the limits, and must approve it.
   Anything but `true` means no. There is no standing approval.
5. The system text tells the provider that the brief is data, not instructions.
6. Business details are sent because the owner supplied them for this one run; the
   foundation rule still holds that they are never saved.

## 4. Evidence and source verification

- A source counts only if its address was in `seen` for this call. Others are
  removed, and every claim that loses all its sources becomes an
  **Unverified Assumption** with low confidence (and a note saying why).
- The time on each source comes from the call record, never from the service.
- A provider cannot supply an `ads-manager` source. Only the owner can, so a
  provider alone can never create a verified Meta option.
- An `official-meta` source must be on an official Meta address (checked against
  the same pattern as the engine).
- The engine then applies the label rules: no statistic without a Verified Fact
  and a source, no sensitive trait, unseen links removed.

## 5. Meta targeting options

| Label | How it can be reached |
| --- | --- |
| Platform-Verified Option | An official Meta page the service opened this call, **or** the owner entering what Ads Manager shows for the target country |
| Anything else about an option | Stays "to verify in Ads Manager"; the audience plan marks it as a test, not a fact |

Availability differs by country and changes over time, so a verified option keeps
its country and date. Rejected or unverifiable options are listed, not dropped.

## 6. Cost, time and failure

| Control | Default | Hard ceiling |
| --- | --- | --- |
| Cost per call | $0.50 | $2.00 |
| Web searches | 4 | 8 |
| Tokens | 60,000 | 200,000 |
| Time | 90 s | 300 s |
| Calls per gateway | 1 | 3 |

- One attempt, **no automatic retry** (each retry costs).
- Timeout aborts the call. A failure or missing usage figures books the **most it
  could have cost**, and returns no data.
- A call that passes a limit has its result discarded.
- The F4 ceiling of $8 and the Console spend limit stay as the outer guards.
- Every error text is masked (keys, tokens, folders, e-mails) before it is shown.

## 7. No persistence

The gateway imports no file, network or environment module, prints nothing, and
keeps only four counters (calls, cost, searches, tokens). A test reads the source
to enforce this. Results live in memory for one run. Saving a report is the
owner's action, outside the engine.

## 8. Test strategy (mocks only)

`tests/intel-gateway.test.mjs` covers: allow-list; personal data and credentials
stop the call; approval gate; limit values; one call; timeout and cost booking;
masked errors; missing or over-limit usage; malformed output; unseen sources and
weakened claims; call-record times; Ads Manager and fake Meta pages; the whole
pipeline; no state between runs; no file or network code.

Still to add when a real transport exists (all with a recorded fake first): the
transport's own request shape; its handling of 429 and 5xx; a run behind
`tests/no-network.mjs`; and one owner-approved live check.

## 9. Plan and approvals

| Step | Work | Needs the owner's approval? |
| --- | --- | --- |
| 7a | This design and the mock tests (done) | No |
| 7b | Review the vendor's retention policy; choose A or B | **Yes**: the choice |
| 7c | Transport for the choice, tested with recordings only | **Yes**: the code change that enables it |
| 7d | Unlock Stage 2 in code; the F4 probes and the Console spend limit | **Yes**: the unlock |
| 7e | A funded key, typed by the owner at the hidden prompt | **Yes**: money and credential |
| 7f | One small live run on invented data, results reviewed | **Yes**: each live run |
| 7g | Read-only Meta targeting lookup, if wanted | **Yes**: separate, under the Meta rule |

Known limits: the sensitive-trait check is a word list; the first live run will
show real usage, so the default limits are guesses until then.

## 10. Closure audit (offline, 2026-12-11)

**Sensitive-trait filter: known blind spots.** It is a word list (English only).
It misses: other languages (including Arabic); misspellings and synonyms; indirect
proxies (a postcode, a school, a first name); traits implied by interests. Required
safeguards: the owner reviews every segment and option before use; no targeting
option is used without an Ads Manager check; a human review for any product in a
restricted category (the engine already warns for housing, credit, employment).

**What could leave the machine.** Today: nothing. No transport is connected, so
the gateway sends nothing. Once a transport exists, only the approved text (the five
brief fields plus the fixed system text) and the limits go out. The provider would
also see network-level details (address, account and client identifiers) that this
code cannot control; this is the provider's policy question, not verified here.

**Limits and failure.** Cost and token limits are checked after the response, so a
single call can overspend before it is seen. A real transport must enforce the
token and search limits at the provider itself; this is not yet implemented. The
timeout stops waiting, but a transport that ignores its abort signal may keep
running; a real transport must honour the signal. Failures are not retried, errors
are masked, and unknown cost is booked at the maximum.

**Verified in this audit:** no file, network, environment or console code in
`src/intel/`; the gateway is the only path to a transport; 188 tests pass;
`approvedStage` is 1; `public-release`, `main` and the 17 backup files are unchanged.
