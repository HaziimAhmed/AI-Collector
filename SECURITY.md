# Security

## Reporting a problem

Please do not describe a security problem in a public issue. Use **Security**, then
**Report a vulnerability** on the repository page. If that button is missing, open an
issue that only asks for a private contact, without any details.

## What must never be in this repository

- API keys, passwords, tokens and `.env` files.
- Real ad reports, lead files, names, phone numbers or e-mail addresses.
- Anything from `data/` except its README. Git ignores the rest.

`.gitignore` covers these, and tests scan the source for keys and personal paths.
Every key-like text in `tests/` is invented.

**If a real key is ever committed,** cancel it at the provider first. Deleting the
file is not enough, because the old version stays in the history.

## Protections in the code

| Protection | Where |
| --- | --- |
| Live AI calls are locked | `engine/policy.mjs` (`approvedStage: 1`) |
| Outgoing connections are blocked in the bridge | `apps/web/bridge/no-outbound.mjs` |
| The bridge answers one local page only | `apps/web/bridge/gate.mjs` |
| E-mails, phone numbers and keys are refused or masked | `src/intel/safe.mjs`, `engine/guard.mjs` |
| Approvals are single-use and tied to one exact text | `apps/web/bridge/connector-routes.mjs` |
| The audit log shows if a record was altered | `src/store/store.mjs` |

## Known limits

The sign-in is **simulated**, so do not put this app on the internet as it is. Names
in free text are not detected. The full list is in
[docs/release/KNOWN-LIMITATIONS.md](docs/release/KNOWN-LIMITATIONS.md).
