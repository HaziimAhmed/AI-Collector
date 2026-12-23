// Release privacy scan: nothing that ships (source, bridge, scripts, public files, docs, the built app)
// may hold a personal Windows folder path, the owner's user name, or a key-shaped secret.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const APP = resolve(__dirname, '../..');
const OWNER = ['haz', 'em'].join(''); // written in pieces so this file does not match itself
const USER_PATH = /[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s'"`]+|\/Users\/[a-z][\w.-]*/i;
const KEY_SHAPE = /(?<![A-Za-z])sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{12,}|ghp_[A-Za-z0-9]{20,}|EAA[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY/;

function files(dir: string, skip: (rel: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const rel = relative(APP, p).replace(/\\/g, '/');
    if (skip(rel)) continue;
    if (statSync(p).isDirectory()) files(p, skip, out); else out.push(p);
  }
  return out;
}
const shipped = () => {
  const skip = (rel: string) => /^(node_modules|dist|\.git|coverage)(\/|$)/.test(rel) || rel.startsWith('src/test') || rel.startsWith('src/api/engine-samples');
  return [...files(APP, skip)].filter((p) => /\.(ts|tsx|mjs|js|json|md|html|css|svg|webmanifest|csv|cmd|txt)$/i.test(p) && !/package-lock\.json$/.test(p));
};

describe('release privacy scan', () => {
  it('no shipped file names a personal user folder or the owner\'s user name', () => {
    const hits = shipped().filter((p) => { const t = readFileSync(p, 'utf8'); return USER_PATH.test(t) || t.toLowerCase().includes(OWNER); }).map((p) => relative(APP, p));
    expect(hits).toEqual([]);
  });

  it('no shipped file holds a key-shaped secret', () => {
    const hits = shipped().filter((p) => KEY_SHAPE.test(readFileSync(p, 'utf8'))).map((p) => relative(APP, p));
    expect(hits).toEqual([]);
  });

  it('the saved engine samples carry no personal folder path or user name', () => {
    const t = readFileSync(join(APP, 'src/api/engine-samples/engine-samples.json'), 'utf8');
    expect(USER_PATH.test(t)).toBe(false);
    expect(t.toLowerCase().includes(OWNER)).toBe(false);
  });

  it('the built app (dist), when present, holds none of them either', (ctx) => {
    const dist = join(APP, 'dist');
    if (!existsSync(dist)) return ctx.skip();
    const hits = files(dist, () => false).filter((p) => { const t = readFileSync(p, 'utf8'); return USER_PATH.test(t) || t.toLowerCase().includes(OWNER) || KEY_SHAPE.test(t); }).map((p) => relative(APP, p));
    expect(hits).toEqual([]);
  });
});
