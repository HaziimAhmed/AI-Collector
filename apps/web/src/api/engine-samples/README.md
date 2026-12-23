# Engine samples (generated, do not edit)

`engine-samples.json` holds results made by the **real AI-Collector engine code** with
**placeholder agents** (fixed answers: no AI provider, no web, no Meta) on the app's
**invented** demo inputs (`src/api/mock/demo-inputs.ts`).

- Label in the app: **Engine output · placeholder agents**. Never Live (`live: false`).
- Made by: `npm run samples` (`node scripts/generate-engine-samples.mjs`), which reads the engine
  in this repository and writes only this file.
- Checked by: `npm run samples:check` and `src/test/engine-samples.test.ts`, which fail when
  the file is out of date, or when the engine's own checkers reject a sample.
- `about.engineFingerprint` is a hash of the engine files that make the samples
  (`scripts/engine-fingerprint.mjs`). It changes only when those files change, not with every commit.
