// The Keep / Fix / Stop / Wait rules.
// These are starting rules of thumb, not Meta's rules. Change the numbers here.

export const LIMITS = {
  keepResults: 5, // results needed before "keep"
  fixSpend: 2, // spend (in targets) before "fix", or "stop" with no results
  stopSpend: 3, // spend (in targets) before stopping an expensive ad
  stopCost: 2, // "expensive" = cost per result above this many targets
  lowClickRate: 1, // warn below this link click rate, %
  highFrequency: 3, // warn above this many views per person
};

// Which suggestion needs attention first.
export const ORDER = ['stop', 'fix', 'wait', 'keep', 'none'];

// "ad" needs spend, results and cpr. "target" is the owner's cost per result.
// Returns { action, reason }. The first rule that fits wins.
export function suggest(ad, target) {
  if (!(target > 0)) return { action: 'none', reason: 'noTarget' };
  if (!ad.kind || ad.spend === null) return { action: 'none', reason: 'noData' };

  // Ads Manager leaves "Results" empty when an ad has none.
  const results = ad.results ?? 0;
  const cost = results ? ad.spend / results : null;

  if (!results && ad.spend >= LIMITS.fixSpend * target) {
    return { action: 'stop', reason: 'noResults' };
  }
  if (ad.spend >= LIMITS.stopSpend * target && cost > LIMITS.stopCost * target) {
    return { action: 'stop', reason: 'veryExpensive' };
  }
  if (results >= LIMITS.keepResults && cost <= target) {
    return { action: 'keep', reason: 'onTarget' };
  }
  if (cost > target && ad.spend >= LIMITS.fixSpend * target) {
    return { action: 'fix', reason: 'aboveTarget' };
  }
  const goodSoFar = cost !== null && cost <= target;
  return { action: 'wait', reason: goodSoFar ? 'fewResults' : 'lowSpend' };
}

// Extra things to look at. They do not change the suggestion.
export function warnings(ad) {
  const list = [];
  if (ad.ctr !== null && ad.ctr < LIMITS.lowClickRate) list.push('lowClickRate');
  if (ad.frequency !== null && ad.frequency > LIMITS.highFrequency) list.push('highFrequency');
  return list;
}
