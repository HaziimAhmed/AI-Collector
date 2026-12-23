# Unified AI gateway (design, 2026-12-12)

**Status: design only.** No provider is connected. `approvedStage` stays 1.
This joins the two routes that exist today into one door:

- **Route A, F4 Claude Code:** `engine/adapters/claude-code.mjs`. It runs inside the
  Windows sandbox, uses the fixed search lines (`engine/queries.mjs`) and the F4
  ledger (`engine/f4/ledger.mjs`). It is built and passed Stage 1.
- **Route B, direct provider (Phase 7):** `src/intel/gateway.mjs`. It has an
  injected `transport` and stand-in tests only.

## 1. One contract, two transports

```
caller (pipeline / orchestrator / bridge)
   -> gateway.request(task)            one entry point
        1. buildOutbound()              five brief fields, size cap, PII/credential stop
        2. estimate()                   engine/estimate.mjs prices, upper bound
        3. approve(exact text, limits)  owner, per run; anything but true = no
        4. ledger.reserve(maxCost)      fail-closed spending book
        5. transport.send()             Route A or Route B (or mock)
        6. ledger.settle(usage)         unknown usage = book the maximum
        7. checkReturned()              plain JSON, opened sources only, no ads-manager
        8. engine validators            research.mjs repair + invariants
   <- result + usage + audit record (no research content kept)
```

`transport(request) -> { raw, seen, usage }` is the only provider-specific part.

| Transport | What it is | When allowed |
| --- | --- | --- |
| `mock` | Returns fixtures; costs nothing | Always (tests, app demo) |
| `claudeCode` | Route A wrapped to the transport shape: `raw` = parsed JSON reply, `seen` = pages the run fetched, `usage` from the adapter | Stage 2 unlocked + key at hidden prompt |
| `directApi` | Route B: one HTTPS call to the chosen provider's official API | After a provider is chosen and its retention policy approved, and Stage 2 unlocked |

The gateway, not the transport, owns approval, limits, privacy and validation, so a
new provider cannot skip them.

## 2. Credential isolation

- The key is typed by the owner at the hidden prompt (`engine/approval.mjs` style),
  held in memory for one run, and passed only to the transport.
- It is never written to disk, logs, results, the bridge, or the app. The browser
  never holds a key.
- Route A keeps its empty temporary settings folder and sandbox user, so the
  owner's normal sign-in is never used.
- Errors pass through `redact()` before anyone sees them.

## 3. Approval gates (all required, per run)

1. Stage unlocked in code (`requireStage(2)`).
2. Owner types `approve` after seeing the exact outbound text, the provider, the
   model, the estimate and the limits.
3. No standing approvals; a second run asks again.
4. The orchestrator gets its own gate before any live runner is connected (today it
   has none, see `docs/orchestration.md` section 7).

## 4. Cost controls

| Layer | Limit |
| --- | --- |
| Per call | gateway `maxCostUsd` (default 0.50, hard 2.00), tokens, searches, time |
| Per run | `engine/limits.mjs` `maxCostUsd` 2 |
| Per F4 programme | ledger ceiling $8 |
| Outside the code | provider console spend limit, set by the owner (the only limit our code cannot bypass) |

The provider must also enforce the token and search caps on its side (request
`max_tokens`, tool use limits), because our checks run after the reply.

## 5. Privacy and retention

- Outbound: allow-list + stop on PII; business details only for this one run.
- Retention: **not verified for any provider.** The owner reads and approves the
  chosen provider's retention and training terms before Route B is built. The
  gateway records which terms version was approved in the run's audit record.
- Inbound: unseen links removed; claims without opened sources become Unverified
  Assumptions; the provider cannot claim Ads Manager checks.
- Nothing from a run is stored by the gateway; the caller decides (and the owner
  saves reports explicitly).

## 6. Offline mock behaviour

- Default transport is `mock`; the bridge and app use it.
- A mock reply is always marked `simulated: true` and costs $0; the gateway still
  runs every check, so tests prove the real path.

## 7. Failure handling

| Failure | Behaviour |
| --- | --- |
| Timeout | abort signal; book max cost; no data |
| Provider error / 429 / 5xx | no automatic retry; masked error; owner may re-approve |
| Missing usage | discard result; book max cost |
| Over a limit | discard result |
| Malformed JSON / extra fields | refuse |
| Ledger cannot write | refuse before sending |

## 8. Build order (each needs approval)

1. Wrap Route A as a transport, mock-tested (no live call).
2. Add the ledger reserve/settle around the gateway.
3. Add the orchestrator approval gate.
4. Route B transport for the chosen provider, tested with recordings.
5. One owner-approved live run on invented data.
