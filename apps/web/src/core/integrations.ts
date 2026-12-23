// Official integrations directory and connector marketplace (one catalogue).
//
// Links: every link below was opened on CHECKED and looked like the service's
// official developer page. Where a page did not load, there is no link.
// Pricing: "unverified" unless the official pricing page was read.
// Scopes: written in plain words; exact scope names must be confirmed in the
// provider's docs when the backend is built.
//
// Status: ONE list for the whole app. Nothing can honestly be Connected, Tested
// or Operational yet: there is no backend, no OAuth app and no credential store.
// This app has no brokerage, exchange or wallet connector of any kind.

export const STATUSES = ['Planned', 'Designed', 'Available', 'Implemented (mock)', 'Awaiting credentials', 'Connected', 'Tested', 'Operational', 'Disabled/failed'] as const;
export type IntegrationStatus = (typeof STATUSES)[number];
export const HONEST_MAX: IntegrationStatus[] = ['Planned', 'Designed', 'Available', 'Implemented (mock)', 'Awaiting credentials', 'Disabled/failed'];

export const CATEGORIES = ['ai', 'marketing', 'crm', 'ecommerce', 'productivity'] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Integration {
  id: string;
  name: string;
  category: Category;
  provider: string;
  kind: 'cloud-service' | 'local-tool';
  purpose: string;
  docs: string | null;
  sdkOrCli: string | null;
  minimumAccess: string[];
  setup: string[];
  pricing: 'free' | 'usage-based' | 'paid' | 'usage-based with free tier' | 'unverified';
  status: IntegrationStatus;
  checkedOn: string;
  dependsOn: string[];
  note?: string;
}

const CHECKED = '2026-12-11';
const OAUTH = ['Backend server with HTTPS', 'Register an OAuth app with the provider', 'Store tokens encrypted on the server', 'Owner approves the connection and its scopes'];
const KEY = ['Backend server', 'Create an API key in the provider console', 'Store the key encrypted on the server (never in this app)', 'Owner approves paid usage'];

const I = (id: string, name: string, category: Category, provider: string, purpose: string, docs: string | null, minimumAccess: string[], o: Partial<Integration> = {}): Integration => ({
  id, name, category, provider, kind: 'cloud-service', purpose, docs, sdkOrCli: null, minimumAccess, setup: OAUTH, pricing: 'unverified',
  status: docs ? 'Available' : 'Planned', checkedOn: CHECKED, dependsOn: ['backend'], ...o,
});

export const INTEGRATIONS: Integration[] = [
  // AI providers (see router.ts for models)
  I('anthropic', 'Anthropic Claude API', 'ai', 'Anthropic', 'Text and vision models for agents', 'https://platform.claude.com/docs/', ['API key for the Messages API only'], { setup: KEY, pricing: 'usage-based', note: 'Pricing page: no free tier.' }),
  I('openai', 'OpenAI API', 'ai', 'OpenAI', 'Text, image and voice models', 'https://developers.openai.com/api/docs/', ['API key restricted to the needed endpoints'], { setup: KEY }),
  I('gemini', 'Gemini API', 'ai', 'Google', 'Text, image, audio models and embeddings', 'https://ai.google.dev/gemini-api/docs', ['API key for the Gemini API only'], { setup: KEY, pricing: 'usage-based with free tier', note: 'Docs redirect to aistudio.google.com/docs.' }),
  I('ai-studio', 'Google AI Studio', 'ai', 'Google', 'Console to create Gemini API keys and test prompts', 'https://aistudio.google.com/', ['Used by the owner directly; no app access'], { setup: ['Owner signs in at AI Studio', 'Creates a key for the backend'], dependsOn: [] }),
  I('ollama', 'Ollama (local models)', 'ai', 'Ollama', 'Run open models on your own computer', 'https://docs.ollama.com/', ['Local HTTP access on localhost only'], { kind: 'local-tool', setup: ['Install Ollama on your computer', 'Pull a model', 'Point the backend at http://localhost'], pricing: 'free', note: 'Free software; hardware costs are yours.' }),

  // Marketing and ads
  I('meta-ads', 'Meta Marketing API', 'marketing', 'Meta', 'Read ad performance; the owner verifies targeting options', 'https://developers.facebook.com/docs/marketing-apis/', ['Read-only ads insights for one ad account'], {
    status: 'Implemented (mock)', note: 'The app shows simulated Meta data. Changing ads or spending is never done from this app (owner approval rule).',
  }),
  I('google-ads', 'Google Ads API', 'marketing', 'Google', 'Read campaign performance', 'https://developers.google.com/google-ads/api/docs/start', ['Read-only reporting for one customer account', 'Developer token (from Google)']),
  I('tiktok-ads', 'TikTok API for Business', 'marketing', 'TikTok', 'Read ad performance', 'https://business-api.tiktok.com/portal/docs', ['Read-only reporting']),
  I('linkedin-ads', 'LinkedIn Marketing API', 'marketing', 'LinkedIn (Microsoft)', 'Read campaign performance', 'https://learn.microsoft.com/en-us/linkedin/marketing/', ['Read-only ad analytics']),
  I('pinterest', 'Pinterest API', 'marketing', 'Pinterest', 'Read ad and pin analytics', 'https://developers.pinterest.com/docs/', ['Read-only analytics']),
  I('ga4', 'Google Analytics Data API (GA4)', 'marketing', 'Google', 'Read website analytics reports', 'https://developers.google.com/analytics/devguides/reporting/data/v1', ['Read-only analytics for one property']),
  I('search-console', 'Search Console API', 'marketing', 'Google', 'Read search performance', 'https://developers.google.com/webmaster-tools', ['Read-only access to one verified site']),
  I('gtm', 'Tag Manager API', 'marketing', 'Google', 'Read tag configuration for audits', 'https://developers.google.com/tag-platform/tag-manager/api/v2', ['Read-only container access']),
  I('mailchimp', 'Mailchimp API', 'marketing', 'Mailchimp (Intuit)', 'Read email campaign results', 'https://mailchimp.com/developer/', ['Read-only reports']),

  // CRM and support
  I('hubspot', 'HubSpot API', 'crm', 'HubSpot', 'Read contacts and deals for lead quality', 'https://developers.hubspot.com/docs', ['Read-only contacts and deals']),
  I('salesforce', 'Salesforce API', 'crm', 'Salesforce', 'Read leads and opportunities', null, ['Read-only leads and opportunities'], { note: 'Docs link not verified (the page returned HTTP 403 to the checker).' }),
  I('pipedrive', 'Pipedrive API', 'crm', 'Pipedrive', 'Read deals and pipeline', 'https://developers.pipedrive.com/docs/api/v1', ['Read-only deals']),
  I('zoho-crm', 'Zoho CRM API', 'crm', 'Zoho', 'Read leads and deals', 'https://www.zoho.com/crm/developer/docs/', ['Read-only leads and deals']),
  I('zendesk', 'Zendesk API', 'crm', 'Zendesk', 'Read support tickets for customer research', 'https://developer.zendesk.com/', ['Read-only tickets (personal data must be removed before analysis)']),

  // E-commerce
  I('shopify', 'Shopify API', 'ecommerce', 'Shopify', 'Read catalog, inventory, orders and reviews', 'https://shopify.dev/docs/api', ['Read-only products, inventory and orders']),
  I('woocommerce', 'WooCommerce REST API', 'ecommerce', 'WooCommerce', 'Read products and orders', 'https://woocommerce.github.io/woocommerce-rest-api-docs/', ['Read-only API key']),

  // Productivity
  I('google-drive', 'Google Drive API', 'productivity', 'Google', 'Read files the owner picks', 'https://developers.google.com/workspace/drive/api', ['Access only to files the owner opens with the app']),
  I('google-sheets', 'Google Sheets API', 'productivity', 'Google', 'Read and write chosen spreadsheets', 'https://developers.google.com/workspace/sheets/api', ['Only the spreadsheets the owner picks']),
  I('google-docs', 'Google Docs API', 'productivity', 'Google', 'Create report documents', 'https://developers.google.com/workspace/docs/api', ['Only documents the app creates']),
  I('google-calendar', 'Google Calendar API', 'productivity', 'Google', 'Read deadlines; create events only with approval', 'https://developers.google.com/workspace/calendar/api', ['Read-only events']),
  I('microsoft-graph', 'Microsoft Graph (Microsoft 365)', 'productivity', 'Microsoft', 'Files, calendar and mail in Microsoft 365', 'https://learn.microsoft.com/en-us/graph/overview', ['Delegated, read-only, only the needed resource']),
  I('notion', 'Notion API', 'productivity', 'Notion', 'Read and write pages the owner shares with the integration', 'https://developers.notion.com/', ['Only pages explicitly shared with the integration']),
  I('slack', 'Slack API', 'productivity', 'Slack (Salesforce)', 'Post reports to one channel, after approval', 'https://api.slack.com/', ['Post to one chosen channel'], { note: 'Docs redirect to docs.slack.dev.' }),
  I('trello', 'Trello API', 'productivity', 'Atlassian', 'Read boards and cards', 'https://developer.atlassian.com/cloud/trello/', ['Read-only boards']),
  I('asana', 'Asana API', 'productivity', 'Asana', 'Read projects and tasks', 'https://developers.asana.com/docs', ['Read-only projects']),
  I('clickup', 'ClickUp API', 'productivity', 'ClickUp', 'Read tasks', 'https://developer.clickup.com/', ['Read-only tasks']),
];

export const integrationById = (id: string) => INTEGRATIONS.find((i) => i.id === id);

export function validateIntegrations(list = INTEGRATIONS): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const i of list) {
    if (seen.has(i.id)) problems.push(`duplicate ${i.id}`);
    seen.add(i.id);
    if (!HONEST_MAX.includes(i.status)) problems.push(`${i.id}: status ${i.status} cannot be true without a backend`);
    if (i.docs && !/^https:\/\//.test(i.docs)) problems.push(`${i.id}: docs must be https`);
    if (/broker|exchange|wallet|trading/i.test(`${i.name} ${i.purpose}`)) problems.push(`${i.id}: money-moving connectors are not allowed`);
  }
  return problems;
}

// ---------- connector architecture (interfaces for the future backend) ----------

export interface ConnectorHealth { status: IntegrationStatus; checkedAt: string; message: string }
/** What every server-side adapter must implement. The browser only ever sees results, never credentials. */
export interface ConnectorAdapter {
  id: string;
  version: string;
  scopes: string[];
  health(): Promise<ConnectorHealth>;
}

/** The only adapter that exists today: it truthfully reports that nothing is connected. */
export function mockAdapter(i: Integration): ConnectorAdapter {
  return {
    id: i.id, version: '0.0.0-mock', scopes: i.minimumAccess,
    health: async () => ({ status: i.status, checkedAt: new Date().toISOString(), message: 'No backend: this connector cannot reach the service. Nothing was sent.' }),
  };
}

/** Token bucket used by adapters to respect provider rate limits. */
export class RateLimiter {
  private tokens: number;
  private last: number;
  constructor(private readonly capacity: number, private readonly perSecond: number, private readonly now: () => number = () => Date.now()) {
    this.tokens = capacity;
    this.last = now();
  }
  tryTake(): boolean {
    const t = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((t - this.last) / 1000) * this.perSecond);
    this.last = t;
    if (this.tokens >= 1) { this.tokens -= 1; return true; }
    return false;
  }
}
