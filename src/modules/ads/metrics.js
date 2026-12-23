// The calculations. A value that cannot be worked out is null, never zero.

// top ÷ bottom, or null when that makes no sense.
function ratio(top, bottom, times = 1) {
  return top === null || !bottom ? null : (top / bottom) * times;
}

// Adds the known values; null when none of them is known.
function sum(rows, key) {
  const known = rows.map((row) => row[key]).filter((value) => value !== null);
  return known.length ? known.reduce((total, value) => total + value, 0) : null;
}

// The numbers for one ad.
export function adMetrics(row) {
  return {
    ...row,
    cpr: ratio(row.spend, row.results), // cost per result
    ctr: ratio(row.clicks, row.impressions, 100), // link click rate, %
    cpm: ratio(row.spend, row.impressions, 1000), // cost per 1,000 views
    frequency: ratio(row.impressions, row.reach), // views per person
  };
}

// Numbers for several ads together.
// Reach is not added up: one person can see more than one ad.
export function totals(rows) {
  const spend = sum(rows, 'spend');
  const impressions = sum(rows, 'impressions');
  const clicks = sum(rows, 'clicks');
  return {
    spend,
    impressions,
    clicks,
    ctr: ratio(clicks, impressions, 100),
    cpm: ratio(spend, impressions, 1000),
    whatsapp: sum(rows, 'whatsapp'),
    leads: sum(rows, 'leads'),
  };
}

// Results of different kinds are never added together or compared.
function withResults(rows) {
  const total = totals(rows);
  const results = sum(rows, 'results');
  return { ...total, results, cpr: ratio(total.spend, results) };
}

function groupBy(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.values()];
}

// An ad with no result yet may have no result type in the report. If the rest
// of its campaign counts only one kind, it belongs to that kind.
export function fillKinds(rows) {
  return groupBy(rows, (row) => row.campaign).flatMap((campaign) => {
    const kinds = [...new Set(campaign.map((row) => row.kind).filter(Boolean))];
    return campaign.map((row) => ({ ...row, kind: row.kind || (kinds.length === 1 ? kinds[0] : '') }));
  });
}

// One line for each campaign and result kind.
export function byCampaign(rows) {
  return groupBy(fillKinds(rows), (row) => JSON.stringify([row.campaign, row.kind]))
    .map((group) => ({ campaign: group[0].campaign, kind: group[0].kind, ...withResults(group) }));
}

// One line for each result kind, across all campaigns.
export function byKind(rows) {
  return groupBy(fillKinds(rows), (row) => row.kind)
    .map((group) => ({ kind: group[0].kind, ...withResults(group) }));
}
