// ONE model router (it builds on the engine's provider gateway design,
// docs/intel-provider-design.md). The catalogue below comes from each
// provider's official model page, opened on CHECKED. Live discovery switches on
// only when a provider is really connected through a backend, and no provider
// is connected. A consumer subscription (ChatGPT, Gemini app, Claude.ai) is not
// assumed to include API access.

export const CHECKED = '2026-12-11';

export type Capability = 'reasoning' | 'coding' | 'general' | 'fast' | 'writing' | 'vision' | 'image' | 'voice' | 'transcription' | 'embeddings';
export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'local';
export type ConnectionLabel = 'official-api-not-connected' | 'external-link' | 'simulated' | 'not-connected';

export interface Provider {
  id: ProviderId; name: string; label: ConnectionLabel; docs: string; modelsPage: string | null; checkedOn: string;
  billing: string; consumerNote: string;
}
export const PROVIDERS: Provider[] = [
  { id: 'anthropic', name: 'Anthropic Claude', label: 'official-api-not-connected', docs: 'https://platform.claude.com/docs/', modelsPage: 'https://platform.claude.com/docs/en/about-claude/models/overview', checkedOn: CHECKED,
    billing: 'Usage-based per million tokens; the pricing page states there is no free tier.', consumerNote: 'A Claude.ai plan is a separate product; the pricing page mentions API credits included with some plans that must be claimed.' },
  { id: 'openai', name: 'OpenAI', label: 'official-api-not-connected', docs: 'https://developers.openai.com/api/docs/', modelsPage: 'https://developers.openai.com/api/docs/models', checkedOn: CHECKED,
    billing: 'unverified (pricing page not read)', consumerNote: 'Not assumed: a ChatGPT subscription is not treated as API access.' },
  { id: 'gemini', name: 'Google Gemini', label: 'official-api-not-connected', docs: 'https://ai.google.dev/gemini-api/docs', modelsPage: 'https://aistudio.google.com/docs/models', checkedOn: CHECKED,
    billing: 'Usage-based paid tier, plus a free tier with limited models (pricing page).', consumerNote: 'Not assumed: a Gemini app plan is not treated as API access.' },
  { id: 'local', name: 'Local models (Ollama)', label: 'not-connected', docs: 'https://docs.ollama.com/', modelsPage: null, checkedOn: CHECKED,
    billing: 'Runs on your own computer; no API bill. Needs suitable hardware.', consumerNote: 'Models are discovered from the local server once it is running and connected.' },
];

export interface ModelEntry { id: string; provider: ProviderId; caps: Capability[]; summary: string; source: string; checkedOn: string }
const M = (provider: ProviderId, id: string, caps: Capability[], summary: string): ModelEntry => ({ id, provider, caps, summary, source: PROVIDERS.find((p) => p.id === provider)!.modelsPage!, checkedOn: CHECKED });

export const MODEL_CATALOGUE: ModelEntry[] = [
  M('anthropic', 'claude-fable-5-2', ['reasoning', 'coding', 'writing', 'vision'], 'For demanding reasoning and long-horizon agentic work.'),
  M('anthropic', 'claude-opus-5-5', ['reasoning', 'coding', 'writing', 'vision', 'general'], 'For long-running agentic coding and knowledge work.'),
  M('anthropic', 'claude-sonnet-5-5', ['general', 'coding', 'writing', 'vision'], 'Best combination of speed and intelligence.'),
  M('anthropic', 'claude-haiku-5-5', ['fast', 'general'], 'High-volume, latency-sensitive tasks such as classification, extraction and routing.'),
  M('openai', 'gpt-6.2-astra', ['reasoning', 'coding', 'vision'], 'Most capable model for the hardest projects.'),
  M('openai', 'gpt-6.2-sol', ['general', 'coding', 'vision'], 'Everyday work, from coding to agents at scale.'),
  M('openai', 'gpt-6.1-terra', ['writing', 'vision', 'general'], 'Fast model for visual reasoning, computer use and natural writing.'),
  M('openai', 'gpt-6-luna', ['fast'], 'Most efficient model for focused, high-volume tasks.'),
  M('openai', 'gpt-image-2.6-sunburst', ['image'], 'Image generation for detailed visual work.'),
  M('openai', 'gpt-realtime-2.1', ['voice'], 'Realtime voice.'),
  M('openai', 'gpt-transcribe', ['transcription'], 'Speech to text.'),
  M('gemini', 'gemini-4-carbon', ['reasoning', 'coding', 'vision'], 'Strongest reasoning model, built for complex software engineering.'),
  M('gemini', 'gemini-4-neon', ['general', 'reasoning', 'vision'], 'Frontier-level intelligence with fast task completion.'),
  M('gemini', 'gemini-4-hydrogen', ['fast', 'general', 'coding'], 'Speed and efficiency for everyday coding and agentic workflows.'),
  M('gemini', 'gemini-4-live', ['voice'], 'Real-time multimodal audio (Live API).'),
  M('gemini', 'gemini-nano-banana-3', ['image'], 'Image generation and editing.'),
  M('gemini', 'gemini-embedding-2', ['embeddings'], 'Multimodal embeddings.'),
  M('gemini', 'gemini-transcribe-1', ['transcription'], 'Speech to text.'),
];

export const TASK_TYPES = ['coding', 'architecture', 'research', 'writing', 'image', 'voice', 'transcription', 'embeddings', 'quick-classification'] as const;
export type TaskType = (typeof TASK_TYPES)[number];

/** What each task needs, best first. The order reflects each model page's own description. */
const NEEDS: Record<TaskType, Capability[]> = {
  coding: ['coding', 'reasoning'], architecture: ['reasoning', 'coding'], research: ['reasoning', 'general'], writing: ['writing', 'general'],
  image: ['image'], voice: ['voice'], transcription: ['transcription'], embeddings: ['embeddings'], 'quick-classification': ['fast'],
};

export interface RouteRequest { task: TaskType; connected: ProviderId[]; preferProvider?: ProviderId; manualModel?: string; allowFallback?: boolean }
export interface RouteResult { model: ModelEntry | null; reason: string; candidates: ModelEntry[]; fallbackUsed: boolean }

export function candidatesFor(task: TaskType): ModelEntry[] {
  const needs = NEEDS[task];
  return MODEL_CATALOGUE.filter((m) => m.caps.includes(needs[0])).sort((a, b) => score(b, needs) - score(a, needs));
}
const score = (m: ModelEntry, needs: Capability[]) => needs.reduce((s, c, i) => s + (m.caps.includes(c) ? needs.length - i : 0), 0) + (m.caps[0] === needs[0] ? 1 : 0);

/**
 * Picks a model. It never returns a model from a provider that is not connected,
 * and it only falls back to another provider when the owner allowed fallback.
 */
export function route(req: RouteRequest): RouteResult {
  const candidates = candidatesFor(req.task);
  const connected = new Set(req.connected);
  if (req.manualModel) {
    const m = MODEL_CATALOGUE.find((x) => x.id === req.manualModel);
    if (!m) return { model: null, reason: 'That model is not in the catalogue.', candidates, fallbackUsed: false };
    if (!connected.has(m.provider)) return { model: null, reason: `${m.id} was chosen, but its provider is not connected. No reply can be generated.`, candidates, fallbackUsed: false };
    return { model: m, reason: 'Chosen by you.', candidates, fallbackUsed: false };
  }
  if (!connected.size) return { model: null, reason: 'No provider is connected, so no model can be used. Connecting one needs a backend with a server-side key.', candidates, fallbackUsed: false };
  const preferred = req.preferProvider ?? candidates[0]?.provider;
  const first = candidates.find((m) => m.provider === preferred && connected.has(m.provider));
  if (first) return { model: first, reason: `Best catalogue match for ${req.task}.`, candidates, fallbackUsed: false };
  if (!req.allowFallback) return { model: null, reason: `The preferred provider (${preferred}) is not connected and fallback is not allowed.`, candidates, fallbackUsed: false };
  const fb = candidates.find((m) => connected.has(m.provider));
  return fb ? { model: fb, reason: `Fallback to ${fb.provider}, which you allowed.`, candidates, fallbackUsed: true } : { model: null, reason: 'No connected provider has a model for this task.', candidates, fallbackUsed: false };
}

/** Today's truth: nothing is connected. A backend health check is the only thing that may change this. */
export const CONNECTED_PROVIDERS: ProviderId[] = [];
