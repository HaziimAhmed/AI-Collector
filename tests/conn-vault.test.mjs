// The vault, with real files in a temporary folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { inspect } from 'node:util';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createVault, deriveMasterKey, createKeyFileProvider, Secret, VaultError } from '../src/connectors/vault.mjs';
import { makeTempVault } from '../src/connectors/testing.mjs';

const SECRET = 'test-token-not-real-ABCDEF123456';

test('a stored secret comes back unchanged, wrapped in a Secret', () => {
  const t = makeTempVault();
  try {
    t.vault.set('google', 'tokens', SECRET, { note: 'harmless' });
    const back = t.vault.get('google', 'tokens');
    assert.ok(back instanceof Secret);
    assert.equal(back.reveal(), SECRET);
    assert.equal(t.vault.get('google', 'missing'), null);
    assert.equal(t.vault.has('google', 'tokens'), true);
  } finally { t.cleanup(); }
});

test('a Secret prints as [redacted] however it is shown', () => {
  const s = new Secret(SECRET);
  assert.equal(String(s), '[redacted]');
  assert.equal(`${s}`, '[redacted]');
  assert.equal(JSON.stringify({ s }), '{"s":"[redacted]"}');
  assert.equal(inspect(s), '[redacted]');
  assert.equal(inspect({ deep: { s } }).includes(SECRET), false);
});

test('the secret never appears in the file bytes (plain, base64 or hex)', () => {
  const t = makeTempVault();
  try {
    t.vault.set('meta', 'tokens', SECRET);
    const bytes = readFileSync(t.file);
    assert.equal(bytes.includes(Buffer.from(SECRET)), false);
    assert.equal(bytes.includes(Buffer.from(Buffer.from(SECRET).toString('base64'))), false);
    assert.equal(bytes.includes(Buffer.from(Buffer.from(SECRET).toString('hex'))), false);
    assert.equal(bytes.includes(t.masterKey), false);
    assert.equal(JSON.parse(bytes.toString()).version, 1);
  } finally { t.cleanup(); }
});

test('every record gets its own random IV, even for the same value', () => {
  const t = makeTempVault();
  try {
    t.vault.set('google', 'a', SECRET);
    t.vault.set('google', 'b', SECRET);
    const data = JSON.parse(readFileSync(t.file, 'utf8'));
    assert.notEqual(data.records['google/a'].iv, data.records['google/b'].iv);
    assert.notEqual(data.records['google/a'].ct, data.records['google/b'].ct);
    assert.equal(Buffer.from(data.records['google/a'].iv, 'base64').length, 12);
  } finally { t.cleanup(); }
});

test('a changed byte is detected', () => {
  const t = makeTempVault();
  try {
    t.vault.set('google', 'tokens', SECRET);
    const data = JSON.parse(readFileSync(t.file, 'utf8'));
    const ct = Buffer.from(data.records['google/tokens'].ct, 'base64');
    ct[0] ^= 0xff;
    data.records['google/tokens'].ct = ct.toString('base64');
    writeFileSync(t.file, JSON.stringify(data));
    assert.throws(() => t.vault.get('google', 'tokens'), VaultError);
  } finally { t.cleanup(); }
});

test('moving a record under another name is detected (it is bound to its place)', () => {
  const t = makeTempVault();
  try {
    t.vault.set('google', 'tokens', SECRET);
    t.vault.set('meta', 'tokens', 'test-token-not-real-OTHER0000');
    const data = JSON.parse(readFileSync(t.file, 'utf8'));
    data.records['meta/tokens'] = data.records['google/tokens'];
    writeFileSync(t.file, JSON.stringify(data));
    assert.throws(() => t.vault.get('meta', 'tokens'), VaultError);
  } finally { t.cleanup(); }
});

test('a wrong key is refused when the vault is opened', () => {
  const t = makeTempVault();
  try {
    t.vault.set('google', 'tokens', SECRET);
    assert.throws(() => createVault({ file: t.file, masterKey: randomBytes(32) }), VaultError);
    // the right key still works
    assert.equal(createVault({ file: t.file, masterKey: t.masterKey }).get('google', 'tokens').reveal(), SECRET);
  } finally { t.cleanup(); }
});

test('a bad key length, bad version and bad ids are refused', () => {
  const t = makeTempVault();
  try {
    assert.throws(() => createVault({ file: path.join(t.dir, 'x.json'), masterKey: Buffer.alloc(16) }), VaultError);
    const data = JSON.parse(readFileSync(t.file, 'utf8'));
    data.version = 99;
    writeFileSync(t.file, JSON.stringify(data));
    assert.throws(() => t.vault.get('google', 'tokens'), VaultError);
    assert.throws(() => t.vault.set('Bad Id', 'x', 'value-long-enough'), VaultError);
    assert.throws(() => t.vault.set('google', 'bad name', 'value-long-enough'), VaultError);
  } finally { t.cleanup(); }
});

test('list() shows names and details only, never values', () => {
  const t = makeTempVault();
  try {
    t.vault.set('google', 'tokens', SECRET, { expiresAt: 5 });
    t.vault.set('meta', 'client', 'test-client-not-real-0001');
    const all = t.vault.list();
    assert.deepEqual(all.map((e) => `${e.connectorId}/${e.name}`), ['google/tokens', 'meta/client']);
    assert.equal(JSON.stringify(all).includes(SECRET), false);
    assert.equal(JSON.stringify(all).includes('test-client-not-real'), false);
    assert.equal(all[0].meta.expiresAt, 5);
    assert.equal(t.vault.list('meta').length, 1);
    assert.equal(t.vault.delete('meta', 'client'), true);
    assert.equal(t.vault.delete('meta', 'client'), false);
  } finally { t.cleanup(); }
});

test('rotate re-encrypts everything: the old key stops working, the values stay', () => {
  const t = makeTempVault();
  try {
    t.vault.set('google', 'tokens', SECRET);
    t.vault.set('canva', 'tokens', 'test-token-not-real-CANVA000');
    const newKey = randomBytes(32);
    t.vault.rotate(newKey);
    assert.throws(() => createVault({ file: t.file, masterKey: t.masterKey }), VaultError);
    const reopened = createVault({ file: t.file, masterKey: newKey });
    assert.equal(reopened.get('google', 'tokens').reveal(), SECRET);
    assert.equal(reopened.get('canva', 'tokens').reveal(), 'test-token-not-real-CANVA000');
    // the open vault object keeps working with the new key
    assert.equal(t.vault.get('google', 'tokens').reveal(), SECRET);
  } finally { t.cleanup(); }
});

test('writes are atomic: a failed rename keeps the old file and leaves no temp file', () => {
  const t = makeTempVault();
  try {
    t.vault.set('google', 'tokens', SECRET);
    const before = readFileSync(t.file);
    let fail = false;
    const flaky = { ...fs, renameSync: (...a) => { if (fail) throw new Error('disk full'); return fs.renameSync(...a); } };
    const v = createVault({ file: t.file, masterKey: t.masterKey, fsImpl: flaky });
    fail = true;
    assert.throws(() => v.set('google', 'other', 'test-token-not-real-NEW00000'), VaultError);
    assert.deepEqual(readFileSync(t.file), before);
    assert.deepEqual(readdirSync(t.dir), ['vault.json']);
    fail = false;
    v.set('google', 'other', 'test-token-not-real-NEW00000');
    assert.deepEqual(readdirSync(t.dir), ['vault.json']);
  } finally { t.cleanup(); }
});

test('deriveMasterKey is stable, 32 bytes, and depends on passphrase and salt', () => {
  const salt = Buffer.from('0123456789abcdef');
  const a = deriveMasterKey('correct horse battery', salt);
  assert.equal(a.length, 32);
  assert.deepEqual(a, deriveMasterKey('correct horse battery', salt));
  assert.notDeepEqual(a, deriveMasterKey('correct horse batterz', salt));
  assert.notDeepEqual(a, deriveMasterKey('correct horse battery', Buffer.from('fedcba9876543210')));
  assert.throws(() => deriveMasterKey('short', salt), VaultError);
  assert.throws(() => deriveMasterKey('correct horse battery', Buffer.from('tiny')), VaultError);
});

test('the key file is created once, reused, and refused inside a git project', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'conn-key-'));
  try {
    const file = path.join(dir, 'keys', 'vault.key');
    const provider = createKeyFileProvider(file);
    const k1 = provider.getKey();
    assert.equal(k1.length, 32);
    assert.deepEqual(createKeyFileProvider(file).getKey(), k1);
    assert.match(readFileSync(file, 'utf8'), /^[0-9a-f]{64}$/);

    writeFileSync(file, 'not a key');
    assert.throws(() => createKeyFileProvider(file).getKey(), VaultError);

    const repo = path.join(dir, 'repo');
    mkdirSync(path.join(repo, '.git'), { recursive: true });
    assert.throws(() => createKeyFileProvider(path.join(repo, 'src', 'vault.key')), VaultError);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
