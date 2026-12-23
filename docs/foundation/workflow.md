# Workflow

Each agent runs separately and receives only what is listed.

| Order | Agent | Receives |
| --- | --- | --- |
| 1 | intake-analyst | Brief |
| 2a | market-researcher | Brief, intake |
| 2b | customer-researcher | Brief, intake |
| 3 | audience-intent-analyst | Brief, 2a, 2b |
| 4 | strategist | Brief, 2a, 2b, 3 |
| 5 | meta-targeting-specialist | Brief, 3, 4 |
| 6 | challenger | Brief, everything so far |
| 7 | Authors of challenged points | Their result and the challenges |
| 8 | copywriter | Brief, revised 3 to 5 |
| 9 | campaign-planner | Brief, revised results, copy |
| 10 | verifier | Brief, everything |
| 11 | challenger (final check) | Brief, draft report, verification |

## Cost control

The owner decides how much runs. Nothing starts by itself.

1. **Pilot first.** After the security tests pass, run a made-up brief with a few
   agents (intake-analyst, one researcher, challenger). For each agent record
   input and output tokens, web searches, time and estimated cost. Under a
   subscription the money figure is an estimate, not a bill.
2. **Then choose.** The owner picks the agents for each run. Before it starts,
   the runner shows the choice and an estimate based on earlier measurements, or
   says that there is none yet.
3. **Extra rounds are off by default.** When the challenger raises a serious or
   blocking objection, the run shows it and asks. A revision or more research
   happens only if the owner approves that round.
4. **Hard limits.** Each run has a maximum for agents, rounds, searches and time,
   set by the owner. Reaching one stops the run and keeps what is finished.
5. **Honest report.** It lists which agents ran. Without the verifier it is marked
   "not verified"; without the challenger, "not challenged".

**What the engine enforces**

- Before anything runs, it shows agents, calls, tokens, time, searches and
  potential cost, and waits for the owner to type `approve`.
- Every extra round shows its own estimate and needs its own `approve`.
- Limits, all changeable, none unlimited: calls (planned plus 3), 20 minutes,
  8 web searches, 8 page reads, 400,000 tokens, 2 US dollars.
- Reaching the limit on calls, time, tokens or cost stops the run.
- Agents have no web tools. The engine sends only the approved search lines in
  `engine/queries.mjs`, each to a separate call that is given nothing else.
- The approval lists those lines word for word.
- The search limit caps how many are sent. The agents, the verifier and the
  challenger then work from what was found.
- Web page reading is switched off (`engine/policy.mjs`).
- A call that fails or reports no usage stops the run.
- Estimates are guesses until F4 measures real runs. Exactness of the limits:
  see `security-boundaries.md`.

## Stops and limits
- If intake finds something essential missing, the run stops and asks the owner.
  It does not guess.
- Step 7 runs only if the owner approves it, and at most once unless the owner
  asks again.
- Step 11 may not start new research. Open objections go into the report.
- The verifier can remove or relabel a claim. No agent can restore it.
- If a step fails, the report says that it is missing.

## Coverage

| Required area | Agent |
| --- | --- |
| Marketing strategy | strategist |
| Customer research and personas | customer-researcher |
| Audience intelligence and buyer intent | audience-intent-analyst |
| Meta Ads targeting | meta-targeting-specialist |
| Market and competitor research | market-researcher |
| Advertising copywriting | copywriter |
| Campaign strategy and optimization | campaign-planner |
| Data validation and research verification | verifier |
| Challenging other agents | challenger |
