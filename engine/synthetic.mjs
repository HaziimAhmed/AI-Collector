// A live run accepts only the made-up briefs in engine/synthetic/. Their exact
// content is fixed below, so real information cannot be slipped into the files.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cleanBrief, fromFile } from '../src/modules/audience/answers.js';

const APPROVED = {
  'brief-a.json': 'f63afe39df4d64f670e8df6508a7b84045e105aa14e85e65c6c33d03ef7923f6',
  'brief-b.json': '496deeb36e52077c85f76aec980e4a8c37b9d64e805351dfc142920f1010984f',
  'brief-c.json': '88d3d3072619d33253db56b6c4e26d7b6b143bf834263f781d07e473a4276669',
};

const fingerprint = (brief) => createHash('sha256').update(JSON.stringify(cleanBrief(brief))).digest('hex');

// The file name of the made-up brief this is, or ''.
export function syntheticName(brief) {
  const wanted = fingerprint(brief);
  return Object.keys(APPROVED).find((name) => APPROVED[name] === wanted) ?? '';
}

export const isSynthetic = (brief) => syntheticName(brief) !== '';

// True if a message to an agent is about one of the made-up businesses.
export function isSyntheticMessage(message) {
  return Object.keys(APPROVED).some((name) => {
    const brief = fromFile(readFileSync(new URL(`synthetic/${name}`, import.meta.url), 'utf8'));
    return isSynthetic(brief) && message.includes(JSON.stringify(brief.offer));
  });
}
