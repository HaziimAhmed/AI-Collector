# Formats

These stay the same whichever engine is used.

## Project brief

Nothing is pre-filled. "Unknown" is a valid answer. A saved brief is a file the
owner chooses to create: `{ "type": "ai-collector-brief", "version": 1, "brief": {} }`.

| Field | Required |
| --- | --- |
| What is sold, and what makes it different | Yes |
| Where the product or service is | No |
| Price or price range, with currency | Yes |
| Where buyers are (they may differ from where the product is) | Yes |
| Goal of the campaign, and how people should respond | Yes |
| Language or languages of the ads | Yes |
| Advertising budget and period, with currency | No, but no budget plan without it |
| What the owner knows about buyers | No |
| Known competitors | No |
| Limits: what must not be said or targeted | No |
| Business name, and may it be used in web searches? | No (default: no) |
| Files added to this project by the owner | No |

## Result of one agent

```text
agent:
summary:            a few sentences
points:             list of
  - id:
  - statement:
  - label:          one of the labels in rules.md
  - why:
  - evidence:       link and date, or where in the brief
  - confidence:     low | medium | high
  - could be wrong if:
open questions:     what the owner should answer or check
```

The challenger returns, for each problem: the point id, the objection, what
evidence or change is needed, and its severity (minor, serious, blocking).

## Final report

1. What was understood from the brief, and what is missing
2. Market and competitors
3. Customer segments and personas, with purchasing power clues
4. Buying-intent signals
5. Locations
6. Audiences to test, with settings marked as firm limit or suggestion
7. Messages and ad copy
8. Test plan, budget, and when to stop
9. Disagreements, risks and weak points
10. Checklist for the owner: what to confirm in Ads Manager
11. Sources

## Exact reply of an agent (used by the engine)

One JSON object and nothing else:

```json
{
  "summary": "a few sentences",
  "points": [
    {
      "statement": "",
      "label": "one of the five labels",
      "why": "",
      "evidence": {},
      "confidence": "low | medium | high",
      "wrongIf": ""
    }
  ],
  "openQuestions": [],
  "data": {}
}
```

| Label | `evidence` |
| --- | --- |
| Your information | `{ "brief": "field id from the brief" }` |
| Verified targeting option | `{ "link": "official Meta page", "date": "YYYY-MM-DD" }` |
| Research finding | `{ "link": "", "publisher": "", "date": "" }` |
| AI hypothesis, Needs testing | `{}` |

- The engine numbers the points. Agents do not choose ids.
- A label without its evidence is changed to "AI hypothesis" and marked.
- challenger adds `objections`: `[{ "pointId", "objection", "needed", "severity" }]`.
- verifier adds `changes`: `[{ "pointId", "action", "label", "reason" }]`, with
  action `confirm`, `relabel`, `remove` or `unverifiable`.
- intake-analyst sets `data.canProceed`.
