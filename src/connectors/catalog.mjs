// The catalog: frozen, plain-data descriptions of the seven services.
// No code runs here and no secret lives here. Facts are written from the services'
// public documentation as we know it. Every address is marked endpointsVerified:false
// until someone checks it against the current official page (see verifyBeforeLive).

// The one address the owner registers with each service as the "redirect URL".
// The app must listen on exactly this path when sign-in is switched on.
export const REDIRECT_URI_DEFAULT = 'http://localhost:8080/oauth/callback';

const SECRETS_NOTE = 'Type secrets ONLY into the local AI-Collector setup screen. Never paste a secret into a chat, an e-mail or a file in the project.';

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const read = (id, description, isDefault = false) => ({ id, description, risk: 'read', default: isDefault });
const write = (id, description) => ({ id, description, risk: 'write', default: false });

const G = 'https://www.googleapis.com/auth/';

const google = {
  id: 'google',
  name: 'Google (Sheets, Drive, Gmail, Analytics, Search Console)',
  authKind: 'oauth',
  freeToSetUp: true,
  costNote: 'Free: a Google Cloud project and an OAuth client cost nothing for this use.',
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  revokeUrl: 'https://oauth2.googleapis.com/revoke',
  apiBase: 'https://www.googleapis.com',
  authorizeExtraParams: { access_type: 'offline', prompt: 'consent' },
  tokenAuthStyle: 'body',
  allowedHosts: ['accounts.google.com', 'oauth2.googleapis.com', 'www.googleapis.com', 'sheets.googleapis.com', 'gmail.googleapis.com', 'analyticsdata.googleapis.com'],
  endpointsVerified: false,
  verifyBeforeLive: 'Check the three OAuth addresses and each API address on developers.google.com before the first real connection.',
  // A Google app left in "Testing" mode loses its refresh token after 7 days.
  refreshTokenMaxAgeDays: 7,
  testingModeNote: 'While the Google app is in Testing mode, the owner must sign in again every 7 days. Publishing the app (or using an internal Workspace app) removes this.',
  scopes: [
    read(`${G}spreadsheets.readonly`, 'Read Google Sheets (cannot change them).', true),
    read(`${G}drive.metadata.readonly`, 'See the names of Drive files (cannot open or change them).', true),
    read(`${G}gmail.readonly`, 'Read Gmail messages (optional, cannot send or delete).'),
    read(`${G}analytics.readonly`, 'Read Google Analytics reports (optional).'),
    read(`${G}webmasters.readonly`, 'Read Search Console data (optional).'),
  ],
  scopeGroups: [
    { id: 'sheets', name: 'Sheets', scopes: [`${G}spreadsheets.readonly`], optional: false },
    { id: 'drive', name: 'Drive', scopes: [`${G}drive.metadata.readonly`], optional: false },
    { id: 'gmail', name: 'Gmail (read only)', scopes: [`${G}gmail.readonly`], optional: true },
    { id: 'analytics', name: 'Analytics', scopes: [`${G}analytics.readonly`], optional: true },
    { id: 'search-console', name: 'Search Console', scopes: [`${G}webmasters.readonly`], optional: true },
  ],
  capabilities: [
    { id: 'sheets-read', description: 'Read cells from a Google Sheet.', method: 'GET', base: 'https://sheets.googleapis.com', path: '/v4/spreadsheets/{spreadsheetId}/values/{range}', needsScopes: [`${G}spreadsheets.readonly`], risk: 'read', main: true },
    { id: 'drive-list-files', description: 'List file names in Drive.', method: 'GET', path: '/drive/v3/files', needsScopes: [`${G}drive.metadata.readonly`], risk: 'read', main: true },
    { id: 'gmail-read-messages', description: 'List Gmail messages (read only).', method: 'GET', base: 'https://gmail.googleapis.com', path: '/gmail/v1/users/me/messages', needsScopes: [`${G}gmail.readonly`], risk: 'read', main: false },
    { id: 'analytics-report', description: 'Run a Google Analytics report (read only).', method: 'POST', idempotent: true, base: 'https://analyticsdata.googleapis.com', path: '/v1beta/properties/{propertyId}:runReport', needsScopes: [`${G}analytics.readonly`], risk: 'read', main: false },
    { id: 'search-console-query', description: 'Read Search Console search results data (read only).', method: 'POST', idempotent: true, path: '/webmasters/v3/sites/{siteUrl}/searchAnalytics/query', needsScopes: [`${G}webmasters.readonly`], risk: 'read', main: false },
  ],
  blockedCapabilities: [],
  limits: ['Google applies per-minute quotas per project; the client backs off on 429.', 'Sheets read: about 300 requests per minute per project (check the current quota page).'],
  healthCheck: { capability: 'drive-list-files', query: { pageSize: '1', fields: 'files(id)' }, readOnly: true, description: 'Asks Drive for one file id. Reads only.' },
  ownerSteps: [
    '1. Open console.cloud.google.com and sign in with the Google account that owns the Sheets.',
    '2. Create a new project (top bar, "New project"). Name it AI-Collector.',
    '3. Open "APIs and services", then "Library", and switch on only the APIs you need: Google Sheets API and Google Drive API (add Gmail API, Google Analytics Data API or Search Console API only if you want them).',
    '4. Open "OAuth consent screen". Choose "External", fill in the app name and your e-mail, and add yourself under "Test users". Leave the app in Testing mode (free).',
    '5. Open "Credentials", then "Create credentials", then "OAuth client ID". Choose "Web application".',
    `6. Under "Authorized redirect URIs" add exactly: ${REDIRECT_URI_DEFAULT}`,
    '7. Copy the Client ID and Client secret that Google shows you.',
    '8. In AI-Collector open Connections, then Google, and type the Client ID and Client secret into the setup screen.',
    '9. Press "Connect", sign in with Google and press Allow. Check the permissions list: they should all say "view" or "read".',
    '10. Because the app is in Testing mode, repeat step 9 every 7 days. AI-Collector warns you one day before.',
    `11. ${SECRETS_NOTE}`,
  ],
};

const meta = {
  id: 'meta',
  name: 'Meta (Facebook and Instagram) - reporting only',
  authKind: 'oauth',
  freeToSetUp: true,
  costNote: 'Free: a Meta developer app costs nothing. Ad spend is never touched by this connector.',
  authorizeUrl: 'https://www.facebook.com/v21.0/dialog/oauth',
  tokenUrl: 'https://graph.facebook.com/v21.0/oauth/access_token',
  revokeUrl: null,
  apiBase: 'https://graph.facebook.com/v21.0',
  tokenAuthStyle: 'body',
  allowedHosts: ['www.facebook.com', 'graph.facebook.com'],
  endpointsVerified: false,
  verifyBeforeLive: 'Meta changes the Graph API version often (v21.0 is a placeholder). Check the current version and the token exchange method before the first real connection.',
  scopes: [
    read('ads_read', 'Read ad account reports (cannot change ads or budgets).', true),
    read('read_insights', 'Read page and Instagram insights (reports).', true),
    read('pages_read_engagement', 'Read page posts and engagement (optional).'),
    write('ads_management', 'WRITE: create or change ads and budgets. Blocked by the owner rule.'),
    write('pages_manage_posts', 'WRITE: publish page posts. Blocked by the owner rule.'),
    write('business_management', 'WRITE: manage business assets. Blocked by the owner rule.'),
  ],
  scopeGroups: [
    { id: 'reporting', name: 'Reports (read only)', scopes: ['ads_read', 'read_insights'], optional: false },
    { id: 'pages', name: 'Page engagement (read only)', scopes: ['pages_read_engagement'], optional: true },
  ],
  capabilities: [
    { id: 'ads-account-list', description: 'List the ad accounts you can read.', method: 'GET', path: '/me/adaccounts', needsScopes: ['ads_read'], risk: 'read', main: true },
    { id: 'ads-insights-read', description: 'Read ad performance numbers (spend is READ, never set).', method: 'GET', path: '/{adAccountId}/insights', needsScopes: ['ads_read'], risk: 'read', main: true },
    { id: 'page-insights-read', description: 'Read page insights.', method: 'GET', path: '/{pageId}/insights', needsScopes: ['read_insights'], risk: 'read', main: false },
  ],
  // BLOCKED by the owner's Meta Ads approval rule: never callable through this connector.
  blockedCapabilities: [
    { id: 'create-campaign', reason: 'Meta Ads approval rule: no ad changes without the owner approving that exact action.' },
    { id: 'create-ad', reason: 'Meta Ads approval rule.' },
    { id: 'publish-ad', reason: 'Meta Ads approval rule.' },
    { id: 'activate-campaign', reason: 'Meta Ads approval rule.' },
    { id: 'pause-campaign', reason: 'Meta Ads approval rule.' },
    { id: 'edit-budget', reason: 'Meta Ads approval rule: budget is typed by the owner per campaign.' },
    { id: 'spend-budget', reason: 'Meta Ads approval rule.' },
    { id: 'publish-page-post', reason: 'Publishing needs the owner approval for that exact post.' },
  ],
  limits: ['Meta limits calls per app and per ad account; the client backs off on 429.', 'Meta tokens last about 60 days and have no refresh token: the owner signs in again when one ends.'],
  healthCheck: { capability: 'ads-account-list', query: { fields: 'id', limit: '1' }, readOnly: true, description: 'Asks for one ad account id. Reads only.' },
  ownerSteps: [
    '1. Open developers.facebook.com and sign in with the Facebook account that manages your ads.',
    '2. Choose "My Apps", then "Create App". Pick the "Business" type and name it AI-Collector.',
    '3. Add the "Marketing API" product to the app.',
    '4. Open "App settings", then "Basic". Copy the App ID and App secret.',
    `5. Open "Facebook Login", then "Settings", and under "Valid OAuth Redirect URIs" add exactly: ${REDIRECT_URI_DEFAULT}`,
    '6. In AI-Collector open Connections, then Meta, and type the App ID and App secret into the setup screen.',
    '7. Press "Connect" and approve ONLY the read permissions (ads_read, read_insights).',
    '8. AI-Collector will never create, change, pause, publish or spend anything on Meta. That needs your own approval each time and is switched off here.',
    `9. ${SECRETS_NOTE}`,
  ],
};

const windsor = {
  id: 'windsor',
  name: 'Windsor.ai (reporting data)',
  authKind: 'api-key',
  freeToSetUp: true,
  costNote: 'Free to set up (there is a free trial; check which plan keeps your sources connected).',
  apiBase: 'https://connectors.windsor.ai',
  apiKeyHeader: 'x-api-key',
  apiKeyPrefix: '',
  allowedHosts: ['connectors.windsor.ai'],
  endpointsVerified: false,
  verifyBeforeLive: 'Windsor documents the key as a URL parameter. This connector never sends keys in the URL, so confirm that Windsor accepts a header (or ask Windsor support) before the first real connection.',
  scopes: [],
  scopeGroups: [],
  capabilities: [
    { id: 'data-query', description: 'Read report rows for a connected source (fields, date range).', method: 'GET', path: '/{connector}', needsScopes: [], risk: 'read', main: true },
  ],
  blockedCapabilities: [],
  limits: ['Row and request limits depend on your Windsor plan.'],
  healthCheck: { capability: 'data-query', params: { connector: 'all' }, query: { fields: 'date', date_preset: 'last_7d' }, readOnly: true, description: 'Reads one small report. Reads only.' },
  ownerSteps: [
    '1. Open windsor.ai and sign in (or create a free account).',
    '2. Connect the data sources you want to read (for example Meta Ads, Google Analytics).',
    '3. Open your account settings or the API page and copy your API key.',
    '4. In AI-Collector open Connections, then Windsor.ai, and type the API key into the setup screen.',
    '5. Press "Check connection". AI-Collector keeps the key in the encrypted vault and sends it only in a header.',
    `6. ${SECRETS_NOTE}`,
  ],
};

const canva = {
  id: 'canva',
  name: 'Canva (designs and exports)',
  authKind: 'oauth',
  freeToSetUp: true,
  costNote: 'Free to set up: a Canva Connect integration is free. Autofill needs a Canva Enterprise plan.',
  authorizeUrl: 'https://www.canva.com/api/oauth/authorize',
  tokenUrl: 'https://api.canva.com/rest/v1/oauth/token',
  revokeUrl: 'https://api.canva.com/rest/v1/oauth/revoke',
  apiBase: 'https://api.canva.com/rest/v1',
  tokenAuthStyle: 'basic',
  allowedHosts: ['www.canva.com', 'api.canva.com'],
  endpointsVerified: false,
  verifyBeforeLive: 'Check the OAuth addresses, scope names and the client authentication method in the Canva Connect docs before the first real connection.',
  scopes: [
    read('profile:read', 'Read your Canva profile name.', true),
    read('design:meta:read', 'See design titles and links.', true),
    read('design:content:read', 'Read design content and export designs.', true),
    read('asset:read', 'Read uploaded assets (optional).'),
    write('design:content:write', 'WRITE: create or change designs (needed for autofill).'),
    write('asset:write', 'WRITE: upload assets.'),
  ],
  scopeGroups: [
    { id: 'designs', name: 'Designs (read only)', scopes: ['profile:read', 'design:meta:read', 'design:content:read'], optional: false },
    { id: 'assets', name: 'Assets (read only)', scopes: ['asset:read'], optional: true },
  ],
  capabilities: [
    { id: 'designs-list', description: 'List your designs.', method: 'GET', path: '/designs', needsScopes: ['design:meta:read'], risk: 'read', main: true },
    { id: 'design-read', description: 'Read one design.', method: 'GET', path: '/designs/{designId}', needsScopes: ['design:meta:read'], risk: 'read', main: true },
    { id: 'design-export', description: 'Export a design as a file.', method: 'POST', path: '/exports', needsScopes: ['design:content:read'], risk: 'read', main: false },
    { id: 'autofill', description: 'Fill a brand template with data (Canva Enterprise only).', method: 'POST', path: '/autofills', needsScopes: ['design:content:write'], risk: 'write', main: false, planRequired: 'enterprise', confirmKey: 'canvaEnterprise' },
  ],
  blockedCapabilities: [],
  limits: ['Canva limits requests per user per minute; the client backs off on 429.'],
  healthCheck: { capability: 'designs-list', query: { limit: '1' }, readOnly: true, description: 'Asks for one design. Reads only.' },
  ownerSteps: [
    '1. Open canva.com/developers and sign in with your Canva account.',
    '2. Choose "Your integrations", then "Create an integration". Pick "Private" and name it AI-Collector.',
    '3. Open "Scopes" and tick only the read permissions listed in AI-Collector (design meta read, design content read, profile read).',
    `4. Open "Authentication" and add exactly this redirect URL: ${REDIRECT_URI_DEFAULT}`,
    '5. Copy the Client ID and generate a Client secret.',
    '6. In AI-Collector open Connections, then Canva, and type the Client ID and Client secret into the setup screen.',
    '7. Press "Connect", sign in to Canva and press Allow.',
    '8. Autofill needs a Canva Enterprise plan. Until you confirm you have one, it stays marked "plan required".',
    `9. ${SECRETS_NOTE}`,
  ],
};

const metricool = {
  id: 'metricool',
  name: 'Metricool (social scheduling and stats)',
  authKind: 'static-token',
  freeToSetUp: false,
  costNote: 'The Metricool API needs the paid Advanced plan. Until the owner confirms the plan, this service is PLAN REQUIRED.',
  apiBase: 'https://app.metricool.com/api',
  tokenHeader: 'x-mc-auth',
  tokenPrefix: '',
  allowedHosts: ['app.metricool.com'],
  endpointsVerified: false,
  verifyBeforeLive: 'Check the API paths and the token header name in the Metricool API docs before the first real connection.',
  serviceBlock: { kind: 'plan', confirmKey: 'metricoolAdvancedPlan', reason: 'The Metricool API needs the paid Advanced plan, which the owner has not confirmed.', nextStep: 'Confirm that you have the Metricool Advanced plan (or upgrade), then enter your user token.' },
  scopes: [],
  scopeGroups: [],
  capabilities: [
    { id: 'brands-list', description: 'List the brands in your Metricool account.', method: 'GET', path: '/admin/simpleProfiles', needsScopes: [], risk: 'read', main: true, planRequired: 'advanced', confirmKey: 'metricoolAdvancedPlan' },
    { id: 'scheduled-posts-read', description: 'Read the posts that are scheduled.', method: 'GET', path: '/v2/scheduler/posts', needsScopes: [], risk: 'read', main: true, planRequired: 'advanced', confirmKey: 'metricoolAdvancedPlan' },
    { id: 'schedule-post', description: 'Schedule a post (needs the owner approval for that exact post).', method: 'POST', path: '/v2/scheduler/posts', needsScopes: [], risk: 'write', main: false, planRequired: 'advanced', confirmKey: 'metricoolAdvancedPlan' },
  ],
  blockedCapabilities: [],
  limits: ['Metricool limits requests per minute; the client backs off on 429.'],
  healthCheck: { capability: 'brands-list', readOnly: true, description: 'Lists brands. Reads only.' },
  ownerSteps: [
    '1. Open app.metricool.com and sign in.',
    '2. Check your plan under "Account". The API needs the Advanced plan. If you do not have it, this connector stays "plan required".',
    '3. Open "Account settings", then "API", and copy your user token.',
    '4. In AI-Collector open Connections, then Metricool, tick "I have the Advanced plan" and type the token into the setup screen.',
    '5. Publishing a post always needs your own approval for that exact post.',
    `6. ${SECRETS_NOTE}`,
  ],
};

const tiktok = {
  id: 'tiktok',
  name: 'TikTok (content and stats)',
  authKind: 'oauth',
  freeToSetUp: false,
  costNote: 'TikTok developer access is for companies only and takes about 1 week to review. Blocked until the owner confirms approval.',
  authorizeUrl: 'https://www.tiktok.com/v2/auth/authorize/',
  tokenUrl: 'https://open.tiktokapis.com/v2/oauth/token/',
  revokeUrl: 'https://open.tiktokapis.com/v2/oauth/revoke/',
  apiBase: 'https://open.tiktokapis.com/v2',
  clientIdParam: 'client_key',
  scopeSeparator: ',',
  tokenAuthStyle: 'body',
  allowedHosts: ['www.tiktok.com', 'open.tiktokapis.com'],
  endpointsVerified: false,
  verifyBeforeLive: 'TikTok uses client_key instead of client_id and comma-separated scopes. Check the PKCE challenge encoding and every address in the TikTok developer docs before the first real connection.',
  serviceBlock: { kind: 'approval', confirmKey: 'tiktokDeveloperApproval', reason: 'TikTok developer access is company-only and needs about 1 week of review. The owner has not confirmed that it was approved.', nextStep: 'Apply for TikTok developer access for your company. When TikTok approves it, confirm it here.' },
  scopes: [
    read('user.info.basic', 'Read your TikTok name and avatar.', true),
    read('video.list', 'Read your list of videos and their stats.', true),
    write('video.publish', 'WRITE: publish videos. Needs the owner approval for each video.'),
    write('video.upload', 'WRITE: upload videos as drafts.'),
  ],
  scopeGroups: [{ id: 'basic', name: 'Profile and video stats (read only)', scopes: ['user.info.basic', 'video.list'], optional: false }],
  capabilities: [
    { id: 'user-info', description: 'Read the connected account name.', method: 'GET', path: '/user/info/', needsScopes: ['user.info.basic'], risk: 'read', main: true },
    { id: 'video-list', description: 'List your videos with view counts.', method: 'POST', idempotent: true, path: '/video/list/', needsScopes: ['video.list'], risk: 'read', main: true },
    { id: 'video-publish', description: 'Publish a video (needs the owner approval for that exact video).', method: 'POST', path: '/post/publish/video/init/', needsScopes: ['video.publish'], risk: 'write', main: false },
  ],
  blockedCapabilities: [],
  limits: ['TikTok limits requests per day per user; the client backs off on 429.'],
  healthCheck: { capability: 'user-info', query: { fields: 'open_id' }, readOnly: true, description: 'Reads the account id. Reads only.' },
  ownerSteps: [
    '1. Open developers.tiktok.com and register with your COMPANY details. Personal accounts cannot get this access.',
    '2. Create an app and apply for the products you need (Login Kit and the Display or Content Posting products). Review takes about 1 week.',
    '3. Wait for the approval e-mail from TikTok. Until then this connector stays BLOCKED.',
    `4. After approval, add exactly this redirect URI to the app: ${REDIRECT_URI_DEFAULT}`,
    '5. Copy the Client key and Client secret.',
    '6. In AI-Collector open Connections, then TikTok, tick "TikTok approved my app" and type the Client key and Client secret into the setup screen.',
    '7. Press "Connect" and approve the read permissions.',
    `8. ${SECRETS_NOTE}`,
  ],
};

const whatsapp = {
  id: 'whatsapp',
  name: 'WhatsApp Business (Cloud API)',
  authKind: 'static-token',
  freeToSetUp: false,
  costNote: 'Sending can work with a token. Meta bills per conversation. Receiving messages needs a public https address, which this local app does not have.',
  apiBase: 'https://graph.facebook.com/v21.0',
  tokenHeader: 'authorization',
  tokenPrefix: 'Bearer ',
  allowedHosts: ['graph.facebook.com'],
  endpointsVerified: false,
  verifyBeforeLive: 'Check the Graph API version, the message path and the template path in the WhatsApp Cloud API docs before the first real connection.',
  scopes: [],
  scopeGroups: [],
  capabilities: [
    { id: 'send-message', description: 'Send one WhatsApp message (needs the owner approval for that exact message).', method: 'POST', path: '/{phoneNumberId}/messages', needsScopes: [], risk: 'write', main: true },
    { id: 'templates-read', description: 'Read your message templates.', method: 'GET', path: '/{wabaId}/message_templates', needsScopes: [], risk: 'read', main: true },
    { id: 'inbound-webhook', description: 'Receive incoming messages (needs a public https address).', method: 'POST', path: '/webhook', needsScopes: [], risk: 'read', main: false, blocked: true, blockedReason: 'Incoming messages need a public https address (a webhook). This local app has none.', confirmKey: 'whatsappPublicHttps' },
  ],
  blockedCapabilities: [],
  limits: ['WhatsApp limits messages per day by your quality tier; the client backs off on 429.', 'Business-started messages need an approved template.'],
  healthCheck: { capability: 'templates-read', params: {}, readOnly: true, needsParams: ['wabaId'], description: 'Reads the template list. Needs your WhatsApp Business account id. Reads only.' },
  ownerSteps: [
    '1. Open developers.facebook.com, create (or open) your Meta app and add the "WhatsApp" product.',
    '2. Open "WhatsApp", then "API setup". Note your Phone number ID and WhatsApp Business account ID.',
    '3. Create a System User token with the whatsapp_business_messaging permission (Business settings, then System users). A temporary test token also works for a day.',
    '4. In AI-Collector open Connections, then WhatsApp, and type the token into the setup screen.',
    '5. Every message you send needs your own approval for that exact message.',
    '6. Receiving messages needs a public https address. It stays BLOCKED until you have one and confirm it.',
    `7. ${SECRETS_NOTE}`,
  ],
};

export const CATALOG = deepFreeze({ google, meta, windsor, canva, metricool, tiktok, whatsapp });
export const CONNECTOR_IDS = Object.freeze(Object.keys(CATALOG));

const AUTH_KINDS = ['oauth', 'api-key', 'static-token'];

// Throws a plain Error with a clear message when a definition is malformed.
export function assertDefinition(def, { allowLoopback = false } = {}) {
  const bad = (why) => { throw new Error(`Bad connector definition${def?.id ? ` "${def.id}"` : ''}: ${why}.`); };
  if (!def || typeof def !== 'object') bad('not an object');
  if (!/^[a-z0-9-]{1,30}$/.test(def.id ?? '')) bad('id');
  if (typeof def.name !== 'string' || !def.name) bad('name');
  if (!AUTH_KINDS.includes(def.authKind)) bad('authKind');
  if (!Array.isArray(def.allowedHosts) || def.allowedHosts.length === 0) bad('allowedHosts');
  const okUrl = (u) => {
    try {
      const p = new URL(u);
      return p.protocol === 'https:' || (allowLoopback && p.protocol === 'http:' && p.hostname === '127.0.0.1');
    } catch { return false; }
  };
  const urls = [def.apiBase, ...(def.authKind === 'oauth' ? [def.authorizeUrl, def.tokenUrl] : [])];
  for (const u of urls) if (!okUrl(u)) bad(`address not https: ${u}`);
  for (const u of urls) if (!def.allowedHosts.includes(new URL(u).hostname)) bad(`host of ${u} is not in allowedHosts`);
  for (const c of def.capabilities) {
    if (c.base && !def.allowedHosts.includes(new URL(c.base).hostname)) bad(`host of ${c.base} is not in allowedHosts`);
  }
  if (typeof def.endpointsVerified !== 'boolean') bad('endpointsVerified');
  if (!Array.isArray(def.ownerSteps) || def.ownerSteps.length < 3) bad('ownerSteps');
  if (!def.healthCheck || !def.capabilities.some((c) => c.id === def.healthCheck.capability)) bad('healthCheck must name a capability');
  const scopeIds = new Set(def.scopes.map((s) => s.id));
  for (const s of def.scopes) if (!['read', 'write'].includes(s.risk) || typeof s.default !== 'boolean') bad(`scope ${s.id}`);
  if (def.scopes.some((s) => s.risk === 'write' && s.default)) bad('a write scope can not be a default');
  if (def.authKind === 'oauth' && !def.scopes.some((s) => s.default)) bad('no default scope');
  if (def.authKind !== 'oauth' && def.scopes.length > 0) bad('scopes only apply to oauth');
  const capIds = new Set();
  for (const c of def.capabilities) {
    if (capIds.has(c.id)) bad(`duplicate capability ${c.id}`);
    capIds.add(c.id);
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(c.method)) bad(`method of ${c.id}`);
    for (const s of c.needsScopes) if (!scopeIds.has(s)) bad(`capability ${c.id} needs unknown scope ${s}`);
  }
  if (def.refreshTokenMaxAgeDays !== undefined && !(Number.isInteger(def.refreshTokenMaxAgeDays) && def.refreshTokenMaxAgeDays > 0)) bad('refreshTokenMaxAgeDays');
  return def;
}
