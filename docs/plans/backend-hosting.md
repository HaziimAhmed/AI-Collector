# Backend and hosting decision (2026-12-12)

**No accounts, purchases or deployments were made.** Prices below are not
researched; check each vendor's own page before deciding. The only verified prices
in the project are the AI prices in `engine/estimate.mjs` (checked 2026-12-11).

## 1. Options

| Option | What it means | Good | Bad |
| --- | --- | --- | --- |
| **A. Local only (recommended now)** | Engine + bridge + SQLite on this computer; app served locally (or as an installed PWA pointing at localhost) | $0 hosting; data never leaves the computer; matches the foundation rules; no new accounts | One computer; no phone access away from home; backups are the owner's job |
| B. Local + private remote access | Option A plus a private tunnel or VPN from the phone to this computer | Phone access without a public server | Computer must stay on; a tunnel service is another account and trust decision |
| C. Small hosted server | One cloud VM or app platform running the bridge, a managed database, a key vault | Multi-device, always on | Monthly cost; the server now holds business data and keys; needs patching, sign-in, backups, a security review |
| D. Managed platform (BaaS) | Hosted auth + database + functions | Fast sign-in and sync | Data with another vendor; lock-in; still needs a server-side place for AI keys |

## 2. Recommendation

1. **Now: Option A.** Finish the product locally with SQLite behind the bridge.
2. **Later, only if phone access is needed:** Option B first.
3. **Option C or D** only when there is a second user or always-on automation, and
   after a security review.

## 3. Minimum infrastructure for each step

| Step | Needs |
| --- | --- |
| A | Node (already installed), the bridge, a data folder, a backup folder (ideally on another drive) |
| B | A + a tunnel/VPN account, device sign-in |
| C | Server, database, secret store, TLS, real sign-in, logging, backups, update routine, spend alerts |

## 4. Costs (structure, not quotes)

- A: $0 beyond electricity; AI usage only when live runs are approved (per-use
  prices in `engine/estimate.mjs`).
- B: a tunnel/VPN plan, possibly free tier; check terms.
- C/D: server or platform plan + database + storage + bandwidth + AI usage. Get
  written quotes first.

## 5. What can stay local in every option

Research runs (foundation rule: start empty, no reuse), Ads Manager CSV reading, the
evidence backup, the F4 sandbox, and API keys (typed per run, never stored).
