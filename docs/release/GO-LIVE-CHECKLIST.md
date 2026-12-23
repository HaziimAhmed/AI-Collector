# Go-live checklist (in order)

Written on 2026-12-22, updated on 2026-12-23. **No step here has been done.** Steps
marked **OWNER** need your own account, money, signature or explicit approval. Later
steps depend on earlier ones. None of this is needed to use AI-Collector on your own
computer.

## Phase 0: decisions (OWNER, no technical work)
1. **OWNER:** choose a licence, or decide to have none ([LICENSING.md](../LICENSING.md)).
2. **OWNER:** choose the first AI provider (Anthropic is the only one with a priced template) and the monthly spending limit you accept.
3. **OWNER:** choose hosting (a small Linux VM with Node 26 or newer), a domain, and where off-machine backups go.

## Phase 1: protect the repository
4. Protect `main`: require a pull request and the **Check** workflow.
5. Switch on Dependabot alerts, secret scanning with push protection, and private vulnerability reporting.
6. Check that the **CodeQL** results show nothing important.

## Phase 2: backend and real sign-in (technical, then OWNER review)
7. Build a hosted backend:
   - real sign-in (password plus a second factor, or a sign-in provider you choose), server sessions and per-user data;
   - move projects, campaigns and approvals from browser storage into the server database (L9 and L2);
   - join the Campaigns screen to `src/platform` (L10); the store upgrade it needs already exists.
8. Merge the three research routes into one, and review masking for Arabic text and names (L4).
9. Independent security review of the backend and of the final rounds.

## Phase 3: infrastructure (OWNER provides accounts; then technical)
10. **OWNER:** create the server, point DNS (`A`/`AAAA` record) to it, and allow ports 80 and 443 only.
11. Install the TLS certificate. Put `apps/web/deploy/nginx.conf.example` in front of `apps/web/deploy/static-server.mjs` and the backend. Turn on HSTS after HTTPS works everywhere.
12. Run the services under systemd with restart on failure. Set up an uptime monitor and log rotation.
13. **OWNER:** set up off-machine encrypted backups (daily) and test one restore on a separate machine ([RECOVERY.md](RECOVERY.md)).
14. Production smoke test: headers, every screen in English and Arabic, backup and restore, the bridge not reachable from outside.

## Phase 4: activate the AI provider (Stage 2, OWNER approval required)
15. **OWNER:** written approval to unlock Stage 2. Then change `approvedStage` to 2 in `engine/policy.mjs`. Today this is the only place the stage is set.
16. **OWNER:** create the provider key in the provider console, limited to the Messages API, with a spending limit at the provider. Put it in the server's secret store. **Never in the app, a `VITE_` variable, the repository or chat.**
17. Add the provider host (for example `api.anthropic.com`) to `ALLOWED_HOSTS` in `src/connector/outbound.mjs`. This is a reviewed code change.
18. Wire `createLiveAdapter({ provider, model, fetchFn })` on the server with the real `fetch`, the key store, the usage log and the rate limiter. Keep the per-call and per-day caps (default $0.50 and $2).
19. **OWNER:** first live call: preview, approve one short invented prompt, and check the cost on the provider's dashboard against the app's usage log.
20. Add the refusal fallback (`fallbacks`) for the chosen model, and re-check the model ids and prices on the activation day.

## Phase 5: external connectors (one at a time, OWNER approval each)
21. **OWNER:** create the OAuth apps (Meta Business, Google Cloud, CRM) with the redirect URI on your domain. Request only the scopes in [CONNECTOR-SPECS.md](CONNECTOR-SPECS.md).
22. Implement server-side OAuth (authorisation code + PKCE), encrypted token storage, refresh, a health check and audit records. A connector shows `Connected` only after its health check succeeds.
23. **OWNER:** sign in to each service and approve its scopes. Test **read-only** calls first (Meta `ads_read`, GA4 read, Sheets read).
24. Campaign launch adapter (Meta first). **OWNER:** approve each exact launch, budget or status change, every time (CLAUDE.md §8). Start with the smallest budget you choose.

## Phase 6: final checks and go-live (OWNER decides)
25. Full QA on the production server, plus a browser run of every screen.
26. **OWNER:** approve the go-live; announce or share the address.
27. After launch: watch costs daily for the first week; review the audit log weekly.

## Credentials and permissions only you can provide
- Server or hosting account, domain and DNS access, TLS certificate (or Let's Encrypt on your server).
- AI provider account, API key and spending limit.
- Meta Business account and app review; Google Cloud project with OAuth consent (sensitive Gmail scopes need Google verification); Google Ads developer token; CRM account.
- Backup storage account.
- GitHub access for any push.
