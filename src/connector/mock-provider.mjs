// The stand-in provider. It makes no call of any kind: it answers from a fixed rule
// (or from a `reply` function a test supplies) and says so. Its usage is counted
// like a real one so that the spending caps can be rehearsed, but no money is spent.

const countTokens = (text) => Math.ceil(String(text).length / 4);

export function createMockProvider({ model = 'sonnet', reply, usage } = {}) {
  return Object.freeze({
    id: 'mock',
    kind: 'mock',
    model,
    endpoint: null,
    async complete({ prompt, maxTokens }) {
      const text = typeof reply === 'function'
        ? String(await reply(prompt))
        : `SIMULATED REPLY. No AI was called. The prompt had ${String(prompt).length} letters.`;
      const outputTokens = Math.min(maxTokens, countTokens(text));
      return {
        text,
        usage: usage ?? { inputTokens: countTokens(prompt), outputTokens },
        seen: [],
      };
    },
  });
}
