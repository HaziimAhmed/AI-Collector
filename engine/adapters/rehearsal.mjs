// A stand-in for an AI engine, to try the limits and approvals. It calls nothing
// and costs nothing. Its answers and usage numbers are invented.

export function rehearsalAdapter() {
  async function adapter({ message }) {
    const objectTo = message.match(/"id": "([a-z-]+-1)"/)?.[1];
    return {
      text: JSON.stringify({
        summary: 'REHEARSAL ONLY: no AI wrote this.',
        points: [{ statement: 'Invented example point.', label: 'AI hypothesis', why: 'rehearsal' }],
        objections: objectTo
          ? [{ pointId: objectTo, objection: 'Invented objection, to try the approval.', severity: 'serious' }]
          : [],
      }),
      usage: {
        inputTokens: 5000, outputTokens: 800, estimatedCostUsd: null,
        searches: 0, pageReads: 0,
      },
    };
  }
  adapter.search = async () => ({
    results: 'REHEARSAL ONLY: nothing was searched.',
    usage: { inputTokens: 800, outputTokens: 100, estimatedCostUsd: null, searches: 1, pageReads: 0 },
  });
  return adapter;
}
