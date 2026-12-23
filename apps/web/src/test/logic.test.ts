import { describe, expect, it } from 'vitest';
import { validateResearchInput } from '@/api/mock/logic';

describe('ported engine rules', () => {
  // The Wilson interval is no longer copied into the app: lead quality comes from the
  // engine (engine-samples.test.ts checks its intervals).

  it('validates the research input like the engine', () => {
    expect(validateResearchInput({ product: 'a', objective: 'b', market: 'c', geography: ['Egypt'] })).toEqual([]);
    expect(validateResearchInput({ product: '', objective: 'b', market: 'c', geography: [] })).toHaveLength(2);
    expect(validateResearchInput({ product: 'mail me: a@b.co', objective: 'b', market: 'c', geography: ['x'] })[0]).toMatch(/personal data/);
  });
});
