# AI Hub architecture (plain English)

The AI Hub is the layer that decides **which model does which job**, **which agent
does which task**, and **which tools may be used**. It lives in `src/hub/` and is
built on top of the existing connector (`src/connector/`) and orchestration
(`src/orchestration/`). It does not replace them.

## The one rule: nothing paid runs here

Live AI calls are **locked** in this delivery. Three things would all be needed to
unlock them: Stage 2 approved, a key held, and the owner's authorization. Even then
`DELIVERY_LOCK` in `providers.mjs` keeps the answer "no". So every task ends at the
**mock provider**, which makes no network call and spends nothing.

## The pieces

| File | What it does |
| --- | --- |
| `providers.mjs` | Real request builders and answer readers for Anthropic and OpenAI, a dated (and **unverified**) price table, and the live gate. Google Gemini and Mistral are catalogue entries only (BLOCKED, not built). |
| `transport.mjs`, `transport-http.mjs` | The only code that may touch a network. Default transport = **denied**. The http one refuses any host not on its allow-list and is never created by the hub itself. |
| `keys.mjs` | Key store by duck type `{has, get, set, remove}`. A key is never in a status, a log or any JSON. The hub only reads a key after the live gate says yes (never). |
| `health.mjs` | unknown -> healthy -> degraded -> down, with a failure threshold, a cool-down and an injected clock. `check()` touches the network only if live is allowed; otherwise it says `MOCK` or `BLOCKED`. |
| `router.mjs` | Task class (draft, summarize, classify, reason, bulk-extract) -> ordered candidates with a cost ceiling. Skips locked, unhealthy and too-expensive candidates, checks the spending book, and explains itself. |
| `agents.mjs` | Agents registered on top of the department map. Permissions stay locked. A grant request is data only. Status: idle, working, blocked, locked, catalogue-only. |
| `orchestration.mjs` | Task -> department -> agent routing, and delegation: a lead splits a task into sub-tasks with dependencies, checked for depth, fan-out and loops, then run through the engine's own `run()` with an offline runner. A failed agent is retried once, then marked blocked and reported. |
| `skills.mjs`, `skills/` | Skills are `SKILL.md` files (front matter + prompt text). They are read as data and **never executed**. Running one fills the template safely and sends it through the router and connector. |
| `tools.mjs` | Tool registry with input checks and permission classes (read, write, spend, publish), approval tokens, MCP server descriptors (connect always refuses) and an audited `callTool` pipeline. No advertising tool can be registered. |
| `index.mjs` | `createHub({ transport, keys, now, audit })` and `status()`. |

## Honest status words

Every item in `hub.status()` has exactly one of `LIVE`, `AUTHENTICATION REQUIRED`,
`PARTIAL`, `MOCK`, `BLOCKED`. In this delivery nothing is `LIVE`:

- mock provider, skills, agents that can run, routes: `MOCK`
- Anthropic and OpenAI: `BLOCKED` (locked, even if a key is held); Gemini, Mistral: `BLOCKED` (not built)
- built-in read-only tools: `PARTIAL` (they run locally and only read); write, spend and publish tools: `BLOCKED`
- MCP servers: `BLOCKED` (the descriptor is stored; no process is started)

## Tool calls

`callTool` runs: check the input against the schema -> check the permission class ->
check the approval token (write, spend, publish only) -> write the audit entry ->
run the tool. The audit holds input **names**, never values. If the audit cannot be
written, the tool does not run. An approval token is made only after the owner says
yes; it is for one tool, one exact input, one use, and it expires.

## Unlocking later (not part of this delivery)

Live use would need the owner's approval for: Stage 2, a key in the vault-backed key
store, a verified price table, a transport allow-list for the provider hosts, and
turning `DELIVERY_LOCK` off in code. None of this is done here.
