# What each outside service would need

**None of these is connected.** "Simulated" means the app uses built-in or imported data and
says so. "Connected" would need a successful authenticated test against the real provider,
and none has been made. Connectors that belong to an AI
assistant (Gmail, Drive, Meta Ads and so on) are **not** app credentials: the app cannot use them.

Shared architecture, already built and tested in the app (`apps/web/src/core/integrations.ts`, `core.test.ts`, `connectors-audit.test.ts`):
- the `ConnectorAdapter` interface;
- `mockAdapter()`;
- a `RateLimiter`;
- honest statuses (`Planned … Implemented (mock) … Awaiting credentials`). `Connected` and `Operational` cannot be claimed without a backend.

Shared rules for every connector at go-live (backend needed for all):
1. **OAuth on the server.** Authorisation-code flow with PKCE, redirect URI on the owner's HTTPS domain, `state` checked.
2. **Tokens** are encrypted at rest on the server (envelope encryption or the host's secrets manager). Refresh tokens are kept server-side only, never in the browser, and rotated on each refresh where the provider supports it.
3. **Health check** = one cheap read call; the status becomes `Connected` only after it succeeds.
4. **Errors and limits:** 429/5xx retried with capped back-off (same policy as `src/connector/retry.mjs`); 401 marks the connector "needs sign-in again"; per-connector rate limiter.
5. **Audit:** one record per call (connector, action, outcome, counts). Never the payload with personal data.
6. **Write actions** (publish, send, spend, change) each need the owner's approval for that exact action.

| Connector | Status today | Auth | Minimum scopes / access | Write actions (each needs owner approval) | Owner must provide |
| --- | --- | --- | --- | --- | --- |
| Meta Ads (Marketing API) | Simulated: Ads Manager CSV import (tested) | Meta Business app + OAuth (system user token for a server) | `ads_read` for one ad account | Create, activate, pause or change budget: **never without approval of the exact action** (CLAUDE.md §8) | Meta Business account, app review, ad account id |
| Google Ads | Not implemented | OAuth + developer token | Read-only reporting for one customer id | Same as Meta | Google Ads account, developer token approval |
| Google Analytics 4 | Not implemented | OAuth | `analytics.readonly` | None planned | GA4 property id |
| Gmail | Not implemented | OAuth | `gmail.compose` (drafts only) if ever needed | Sending: approval per message | Google account; Google app verification for sensitive scopes |
| Google Sheets | Simulated: CSV import (tested) | OAuth | `spreadsheets.readonly`, or `drive.file` for app-created sheets | Writing rows: approval | Google account |
| CRM (HubSpot or other) | Not implemented | OAuth (HubSpot private app or public app) | `crm.objects.contacts.read`, `crm.objects.deals.read` | Creating or updating records: approval | CRM account and choice of CRM |
| TikTok, LinkedIn, Snapchat Ads | Not implemented | OAuth | Read-only reporting | Same as Meta | Each ad account |
| AI providers (Anthropic first) | Template locked (`providers.mjs`) | API key on the server | One key per provider, limited to the needed API | Every call: preview + approval + caps | Stage 2 approval, key, spending limit at the provider |

Scopes above are the narrowest the providers' public docs list. Re-check each scope against the provider's current documentation on the day of activation; they change.
