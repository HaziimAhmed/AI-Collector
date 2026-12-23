# Connector architecture (outside services)

This is the part of AI-Collector that talks to outside services: Google, Meta,
Windsor.ai, Canva, Metricool, TikTok and WhatsApp. (The older `src/connector/`
folder, singular, is the AI model connector. This one, `src/connectors/`, is plural
and separate.)

## The layers (bottom to top)

1. `errors.mjs` - the error types and the function that hides secrets from any text.
2. `vault.mjs` - an encrypted file for keys and tokens (AES-256-GCM, a new random IV
   per record, each record locked to its connector id and name). A wrong key or a
   changed file is refused. Secrets come back wrapped, and print as `[redacted]`.
3. `http.mjs` - the web client. Time limits, careful retries, a size limit, an
   allow-list of hosts, https only, secrets never in the address. It runs on a
   "transport": `deniedTransport` (the default, refuses everything), a mock, a real
   one (`createFetchTransport`), or the local test server's transport.
4. `oauth.mjs` - sign-in (authorization code with PKCE), refresh, api keys, static
   tokens. One refresh at a time per service, even with ten callers at once.
5. `catalog.mjs` - plain data describing the seven services: scopes (permissions),
   capabilities (what we can ask), limits, owner setup steps, health check.
6. `status.mjs` - the single honest status word.
7. `manager.mjs` - the one door the app uses: list, describe, sign in, call, health,
   disconnect, reconnect plan. It checks every rule before anything is sent.
8. `adapters/mock.mjs` - labelled sample data for screens and tests.
9. `loopback.mjs` and `testing.mjs` - a fake provider on `127.0.0.1` and test helpers.

## What the five status words mean

| Status | Meaning |
| --- | --- |
| LIVE | Signed in, a health check through the REAL connection worked in the last 24 hours, and nothing the service is meant to do is blocked. |
| AUTHENTICATION REQUIRED | No sign-in or key yet, or it ran out. Google apps in Testing mode need a new sign-in every 7 days (we warn 1 day before). |
| PARTIAL | Signed in, but a capability is blocked or needs a plan, or the check is missing, old, failed, or was not made (network off). |
| MOCK | Fake sample data, or the check ran against a fake local server. |
| BLOCKED | The whole service is held back: Metricool until the paid plan is confirmed, TikTok until its developer approval is confirmed. |

LIVE can never come from a mock or from the local fake server. Only a check on a
transport of kind `real` can make it LIVE. Meta stays PARTIAL even when everything
works, because every write, publish and spend action is blocked by your Meta Ads
approval rule. WhatsApp stays PARTIAL because incoming messages need a public https
address.

## Safety rules built in

- Default network: OFF. Without a transport you pass in, every request is refused and
  the refusal counter shows zero attempts reached the network.
- Only the hosts listed for each service are allowed. Redirects are refused.
- Sign-in permissions default to read-only. A permission that can change things needs
  `acknowledgeWriteScopes: true`.
- Any action that changes something outside (send a message, schedule a post,
  autofill) also needs `ownerApproved: true` on that one call.
- Meta create/change/pause/publish/spend actions are blocked outright.
- Api keys and tokens go in headers only. A secret in the address is refused.

## How you switch a real connection on later (nothing is live today)

1. Pick a service and follow its numbered steps (the app shows them from `ownerSteps`).
   Google, Meta, Windsor.ai and Canva are free to set up.
2. Type the keys ONLY into the local AI-Collector setup screen. Never paste them into
   a chat.
3. Someone checks the addresses marked `verifyBeforeLive` against the service's current
   documentation, then sets `endpointsVerified` to true.
4. The app creates the manager with `createFetchTransport()` (kind `real`) instead of the
   default. This is a deliberate code change that needs your approval.
5. Press "Check connection". Only a successful check through the real connection can
   show LIVE.

## What is NOT live

Nothing. No real credentials exist, no real service has been contacted, and every
address in the catalog is marked `endpointsVerified: false`. The tests use real sockets,
but only to a fake provider on `127.0.0.1` that the tests start themselves.

## Honest notes

- Vault file permissions: we request owner-only permissions, but Windows mostly ignores
  that. The real protection is the encryption plus keeping the key file in your own user
  folder, outside the project (`createKeyFileProvider` refuses a place inside a git project).
- Windsor.ai documents its key as a URL parameter. We never send keys in a URL, so
  whether Windsor accepts a header must be confirmed first.
- The redirect address owners register is `REDIRECT_URI_DEFAULT` in `catalog.mjs`
  (`http://localhost:8080/oauth/callback`). The app must listen on that path.
- Owner confirmations (plan, approval) are stored in the vault per service.

## Tests

`$env:EXPECT_PRIVACY_FIX='1'; node --test tests/conn-*.test.mjs`
