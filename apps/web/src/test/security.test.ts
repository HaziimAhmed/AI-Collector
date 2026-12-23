// No secrets in the front end. Links: placeholder domains and the local bridge anywhere;
// official documentation hosts (each opened and checked on 2026-12-11) only in the catalogue files.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? (n === 'test' ? [] : files(p)) : [p];
});

const SECRET = /(sk-[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|EAA[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|api[_-]?key\s*[:=]\s*['"][^'"]{8,}|access[_-]?token\s*[:=]\s*['"][^'"]{8,}|password\s*[:=]\s*['"][^'"]+)/i;
const URL_RE = /https?:\/\/[^\s'"`)]+/g;
const ALLOWED_HOSTS = /^https?:\/\/(localhost|127\.0\.0\.1|example\.com|example\.org|ui\.shadcn\.com)(:\d+)?(\/|$)/;
const CATALOGUES = /[\\/]core[\\/](integrations|router|skills|academy|security)\.ts$/;
const OFFICIAL = new Set(['ai.google.dev', 'aistudio.google.com', 'api.slack.com', 'business-api.tiktok.com', 'cli.github.com', 'code.visualstudio.com', 'developer.atlassian.com', 'developer.clickup.com', 'developer.zendesk.com', 'developers.asana.com', 'developers.facebook.com', 'developers.google.com', 'developers.hubspot.com', 'developers.notion.com', 'developers.openai.com', 'developers.pinterest.com', 'developers.pipedrive.com', 'docs.github.com', 'docs.gitlab.com', 'docs.ollama.com', 'docs.python.org', 'git-scm.com', 'github.com', 'learn.microsoft.com', 'mailchimp.com', 'nodejs.org', 'owasp.org', 'platform.claude.com', 'shopify.dev', 'woocommerce.github.io', 'www.zoho.com']);
const FIXTURE = /not-a-real/; // the deliberately insecure teaching sample in core/security.ts

describe('front-end safety', () => {
  const sources = files(root).filter((f) => /\.(ts|tsx|css)$/.test(f));

  it('contains no secret-shaped text', () => {
    for (const f of sources) {
      const hit = readFileSync(f, 'utf8').match(SECRET);
      expect(hit && !FIXTURE.test(hit[0]) ? hit[0] : null, f).toBeNull();
    }
  });

  it('links only to placeholder domains or the local bridge', () => {
    for (const f of sources) {
      for (const raw of readFileSync(f, 'utf8').match(URL_RE) ?? []) { const url = raw.replace(/[.,;:]+$/, '');
        if (ALLOWED_HOSTS.test(url)) continue;
        expect(CATALOGUES.test(f) && url.startsWith('https://') && OFFICIAL.has(new URL(url).hostname), `${f}: ${url}`).toBe(true);
      }
    }
  });
});
