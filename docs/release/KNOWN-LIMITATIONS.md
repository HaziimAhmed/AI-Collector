# Known limitations

Severity is for a **local, single-owner** app. Anything marked "before sharing" matters only if the app is hosted or used by others.

## Already fixed (for reference)
| Was | Now |
| --- | --- |
| An approved connector hash could be replayed | Single-use, bound to the exact text, expires after 10 minutes (`connector-approvals.test.ts`, `release-readiness.test.ts`) |
| The spending book was lost on restart | Saved in the store before each call; the caps hold after a restart, and a restore never lowers it. If the store is closed, the connector sends nothing (503) |
| A closed store could not be restored in the app | A verified backup can be listed and restored while closed; the closed file is kept as the safety copy. Manual steps: [RECOVERY.md](RECOVERY.md) |
| A newer schema opened silently | Refused; the store stays closed with the reason |
| A 0-byte database opened as a new, empty store without notice | Refused when backups exist; otherwise it opens with a warning |
| A non-database file stayed open (Windows could not move it) | The file is closed on refusal |
| A personal folder path was in the built app | Removed; a test scans the source, docs and `dist` |
| Connector: cost under-counted, and a crash on unknown roles | Fixed (`connectors-audit.test.mjs`) |

## Still open
| # | Severity | Limitation | What it means / what to do |
| --- | --- | --- | --- |
| L1 | Info | The history starts with one commit that holds the whole project. | The earlier history is private, because it holds working notes. |
| L2 | Medium, before sharing | **Sign-in is simulated.** The bridge accepts only `localhost`, the exact origin `http://localhost:8080`, a client header, fixed routes and methods. A web page cannot forge these, but another program on the same computer can. | A per-install secret token was considered and **not added**: the browser app would have to receive the token from the dev server on port 8080, which any local program can also read, so it would add work without real protection. Real sign-in needs a real backend before the app is hosted or shared. Do not describe it as secure sign-in. |
| L3 | Medium-low | The audit chain cannot detect a whole-file swap or the deletion of the newest records together with a backup; a restore rewinds the audit log and single-use approvals to the backup (the safety copy keeps the newer ones). | Keep a copy of `AI-Collector-data` elsewhere. Decide whether a restore should append instead. |
| L4 | Medium, before any live provider | Masking is pattern-based (English, emails and phone numbers; names in free text are not caught); there are three separate research routes that should become one. | Both are needed before Stage 2. Stage 2 is locked. |
| L5 | Fixed 2026-12-23 | The store had no upgrade path between file formats. | Format 2 upgrades format 1 by itself, after a verified backup (`store-migration.test.mjs`). An older app version cannot open an upgraded file. |
| L6 | Fixed 2026-12-23 | Saved samples named the engine commit, so every engine commit broke 3 tests. | They now store a fingerprint of the engine files that produce them. Run `npm run samples` only when those files change. |
| L7 | Low | `apps/web/deploy/static-server.mjs` now serves the build with security headers (tested). It has no TLS and no sign-in; it must sit behind an HTTPS proxy. The service worker caches the app shell. | A real server and domain are needed for hosting (`apps/web/deploy/DEPLOYMENT.md`). |
| L8 | Info | **Not tested:** the app and bridge together in a browser on ports 8080 and 8787 (the bridge itself is tested on a free port); a real Ads Manager export; any live AI provider (none is connected). | Try the first two before relying on the results for real decisions. |
| L9 | Medium, before sharing | Campaigns, projects, tasks and approvals made in the app's Core screens are kept in **this browser's local storage** (per profile and project), not in the SQLite store. Clearing the browser removes them. | Move them to the server database together with real sign-in. |
| L10 | Medium | **Three tested engine parts have no screen or route yet:** `src/hub`, `src/platform` and `src/connectors`. | Join them to the app one at a time. The Campaigns screen (L9) is the natural first one. |

## Services that need the owner's sign-in or decision
Nothing below was connected or contacted. Each needs your explicit approval, and most need a backend that does not exist yet (see [INTEGRATIONS.md](INTEGRATIONS.md)):
- **Any AI provider** (Anthropic, OpenAI, …): Stage 2 unlock, provider choice, your key, and spending caps at the provider.
- **Meta Ads:** reading reports is allowed; publishing, activating, pausing or spending needs your approval for each exact action (project rule).
- **Google Sheets, Drive and Gmail; HubSpot or another CRM; e-commerce and productivity tools in the catalogue:** your sign-in and a backend.
