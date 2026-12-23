# Compare Models (specification, 2026-12-12)

**Status: specification only.** No provider is connected, so nothing can be compared
for real yet.

## 1. What the owner gets

One screen where the same task (an invented brief by default) is sent to two or
three chosen models, side by side, with cost, time and quality checks for each.

## 2. Screen

| Area | Contents |
| --- | --- |
| Task | Task type (research, copy, analysis), the brief form, "use invented sample" switch (on by default) |
| Models | Up to 3, from the gateway catalogue; each shows provider, status (Not connected / Mock / Connected), price source and date |
| Data-flow box | Exactly what will be sent, to which provider, and that the provider's retention terms apply; link to the approved terms version |
| Estimate | Per model: low-high cost and the run total, from `engine/estimate.mjs` prices with their "checked" date |
| Approve | One button per run: "Send this text to these N providers, up to $X". Disabled until every model is Connected or Mock |
| Results | One column per model: the validated result, evidence labels, rejected items, warnings, actual cost, time, and the engine's checks (sourced claims, rejected statistics, privacy verdict) |
| Mock mode | A banner "Simulated: no model was called"; results come from fixtures; cost $0 |

Arabic and English, RTL; the data-flow box is never hidden on small screens.

## 3. Gateway contract

```
POST /compare/estimate   { taskType, input, models[] }      -> { perModel[], total, pricesChecked }
POST /compare/run        { approvalId, taskType, input, models[] }
                                                             -> { runId, results[] }
result: { model, provider, transport: mock|claudeCode|directApi,
          ok, doc | error, usage {costUsd, tokens, searches, ms}, checks {...} }
```

- `/compare/run` refuses without a fresh approval whose stored hash matches the exact
  input, model list and cost cap.
- Each model is one gateway request, run one after another, so a cap reached
  stops the remaining models.
- Fallback to a different model happens only if the owner ticked it for that run.

## 4. Rules

- A model never shows "Connected" unless a real call succeeded in this setup.
- A consumer subscription (ChatGPT, Gemini, Claude apps) is not API access.
- No real customer data in the default sample; a typed brief passes the same
  outbound privacy stop as research.
- Results are not saved unless the owner saves them to a project.

## 5. Tests

Estimate matches the price table; run refused without approval or with a changed
input; cap stops later models; mock results labelled; data-flow box lists every
provider; Arabic layout; no key in any browser bundle.
