# Roadmap

Everything under **Done** runs offline, with no AI provider, no web access and no ad
account. Everything under **Next** still needs work or a decision.

## Done

- Ad report reading, Keep / Fix / Stop / Wait rules, lead quality, cost per qualified
  lead, recommendations and campaign planning.
- The app, in English and Arabic, with a demo mode and an engine mode.
- Ad copy from fixed templates in English, Modern Standard Arabic and Egyptian Arabic,
  with a compliance check.
- An offline orchestrator with an approval gate and a tamper-evident project store.
- Personal data is masked or refused; `npm --prefix apps/web run check:data` checks a
  file without showing its contents.
- AI hub, platform and outside-service modules, tested but not used by a screen yet.

## Next

| Step | Why |
| --- | --- |
| Join the Campaigns screen to `src/platform` | Campaigns live in the browser today and can be cleared by accident |
| Give `src/hub` and `src/connectors` a screen | They work in tests only |
| Try the rules on a real, anonymised ad report and lead file | So far only invented data has been used |
| Have a native speaker review the Arabic templates | See the [review sheet](../apps/web/docs/ARABIC-REVIEW-SHEET.md) |
| Make the three research routes one | Needed before any live AI call |
| Make the first page load smaller | The main file is about 600 KB |

## Live AI calls (Stage 2, locked)

`engine/policy.mjs` holds `approvedStage: 1`. Unlocking it is the owner's decision and
needs, in this order:

1. The isolation check passing in Windows Sandbox, with networking off.
2. A choice of provider route and acceptance of its data-retention terms
   ([gateway design](plans/unified-gateway.md)).
3. An API key with a spending limit set at the provider, typed only at a hidden prompt.
4. A separate change to `approvedStage`, with its tests.
5. A person typing `approve` for each question. Limits in the code: $0.40 for a
   question, $8 in total. One reply can go slightly over before the stop takes effect.
