# AI Connector (mock only)

**Status: built and tested with a stand-in provider only.** No real provider, no key,
no network. `approvedStage` stays 1 in `engine/policy.mjs`.

Where: `src/connector/` (adapter, mock-provider, keystore, spending, outbound, connector, runner).
Design: [unified gateway](plans/unified-gateway.md) (this is the connector part of that design).

| Piece | What it does |
| --- | --- |
| `adapter.mjs` | The interface a provider must meet (`id`, `kind`, `model`, `endpoint`, `complete`). |
| `mock-provider.mjs` | The stand-in. Calls nothing; counts usage so the caps can be rehearsed. |
| `keystore.mjs` | Where a key would live: engine memory only, never shown, never saved. No key is used in this build. |
| `spending.mjs` | Per-call and per-day caps (default $0.50 / $2, hard $2 / $5). Reserve the maximum first, settle the real cost after (never below what the provider reports); unknown cost stays booked at the maximum. With a `ledger` (the bridge passes the local store) the book is saved before each call, so the caps hold after a restart; if it cannot be read or saved, the call is refused. |
| `outbound.mjs` | The only hosts a live adapter may reach. The list is empty. |
| `connector.mjs` | The one door: mask the prompt, live gate, owner approval, caps, call with a time limit, check and mask the reply. |
| `runner.mjs` | Lets the orchestrator use the connector; the orchestrator's own approval gate runs first. |

## Why a live provider is impossible today
A live adapter is refused when the connector is built unless **all** of these hold:
`approvedStage >= 2` (locked), a key is held, and its host is on the outbound list (empty).
Even then every call needs the owner's approval of the exact masked text. Turning any of
these on is a code change that needs the owner's approval.

## Not done (needs the owner)
A real adapter; choosing a provider and reading its retention terms; saving the spending
book to disk; the owner's console spend limit (the only limit our code cannot bypass).
