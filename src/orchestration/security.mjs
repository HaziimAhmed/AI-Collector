// Security and privacy review of everything the team produced. It is code, not
// an AI agent, so its answer is the same every time. It scans text only; it
// cannot judge meaning (see the blind spots in docs/orchestration.md).

import { redact } from '../intel/safe.mjs';

export function privacyReview(outputs) {
  const findings = [];
  for (const [role, value] of Object.entries(outputs ?? {})) {
    const text = JSON.stringify(value) ?? '';
    if (redact(text) !== text) findings.push({ role, kind: 'personal data, a secret or a folder path' });
  }
  return {
    role: 'security-privacy',
    verdict: findings.length ? 'block' : 'pass',
    findings,
    scanned: Object.keys(outputs ?? {}),
  };
}
