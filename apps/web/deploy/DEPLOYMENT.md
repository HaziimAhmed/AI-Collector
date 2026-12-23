# Deployment guide (prepared, NOT deployed)

Nothing in this guide has been run against a real server, domain or account. It says
what to do at go-live and what is already tested on this computer.

## 1. What runs where

| Part | Today (tested here) | Production (to provision) |
| --- | --- | --- |
| App (React build in `dist/`) | `node deploy/static-server.mjs` on a random port; headers tested in `src/test/production-server.test.ts` | Same server behind a reverse proxy with HTTPS (`deploy/nginx.conf.example`), or any static host that can set the same headers |
| Engine bridge | `npm run bridge`, `127.0.0.1:8787`, accepts only `http://localhost:8080` | **Not exposed.** It has no sign-in. Going online needs a real backend with sign-in, sessions and per-user data first (see the go-live checklist) |
| Local store | `AI-Collector-data/collector.db` (SQLite, `node:sqlite`) next to the app | A server database or the same SQLite file on a server disk with daily off-machine backups |
| AI providers, ad platforms, Google, CRM | Locked. Stand-in provider only | Need the owner's accounts, keys and Stage 2 approval |

## 2. Environment variables

| Name | Where | Default | Meaning |
| --- | --- | --- | --- |
| `VITE_API_MODE` | build time | `mock` | `mock` = labelled demo data, `http` = screens ask the bridge |
| `VITE_ENGINE_URL` | build time | `http://localhost:8787` | Bridge address; only localhost/127.0.0.1 accepted |
| `PORT`, `HOST` | `deploy/static-server.mjs` | `4173`, `127.0.0.1` | Where the built app is served; 8080 and 8787 are refused |
| `BRIDGE_ORIGIN` | `deploy/static-server.mjs` | `http://127.0.0.1:8787` | Allowed in the CSP `connect-src` |

`VITE_*` values are visible to anyone who opens the site. **No key, token or password
belongs in any of them.** Provider keys will live only on the server, in a secrets manager
or an environment file readable by the service account alone, never in the repository.

## 3. Production build and check

```
npm ci
npm run check            # typecheck, all tests, build
node deploy/static-server.mjs --port 4173
```

Then open `http://127.0.0.1:4173` and confirm the headers with your browser's network tab.

## 4. HTTPS, domain and DNS (owner to provide)

- A domain (for example `app.<your-domain>`), an `A`/`AAAA` record to the server.
- A certificate (Let's Encrypt is free). Enable HSTS only after HTTPS works everywhere.
- Server: any small Linux VM with Node 24 or newer (the store uses `node:sqlite`).

## 5. Logging, monitoring, error reports

- Proxy access and error logs (see the nginx example).
- Run the static server and bridge under a service manager (systemd) with restart on failure.
- Uptime check on `/` from an external monitor (owner's choice of service).
- Error reporting service: not chosen. Any choice must not receive personal data.

## 6. Backups, recovery, rollback

- In-app: backup and restore of the store are built and tested (`bridge-store-archive.test.ts`,
  `release-readiness.test.ts`).
- Off-machine: copy `AI-Collector-data/backups/` daily to storage the owner controls
  (encrypted). Not set up: it needs the owner's storage account.
- Rollback: keep the previous `dist/` and engine commit; switch back and restart. See
  `DELIVERY/ROLLBACK.md` in the integration workspace.
