// The vault: an encrypted file that holds tokens and keys.
//
// - Cipher: AES-256-GCM, a new random 12-byte IV for every record.
// - Each record is bound to its place: the "additional authenticated data" is the
//   connector id plus the record name, so a record can not be moved or renamed in
//   the file without the check failing.
// - The file is versioned JSON. It is written to a temporary file first and then
//   renamed over the old one, so a crash never leaves half a file.
// - Wrong key or edited file -> VaultError. Nothing is guessed or repaired.
// - list() shows names and harmless details only. Secret values come back wrapped
//   in a Secret, which prints "[redacted]" if anyone logs it.
//
// HONEST NOTE about Windows: we ask for owner-only file permissions (mode 0600), but
// Windows mostly ignores that. The real protection on Windows is (1) the encryption
// and (2) keeping the key file in your own user folder, outside the project.

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { inspect } from 'node:util';
import { VaultError } from './errors.mjs';

export { VaultError };

const FORMAT_VERSION = 1;
const ID = /^[a-z0-9-]{1,30}$/;
const NAME = /^[a-z0-9._-]{1,40}$/;
const CHECK_TEXT = 'ai-collector-vault-check';
const HIDDEN = '[redacted]';

// ---- Secret wrapper ----------------------------------------------------------
const hidden = new WeakMap();
export class Secret {
  constructor(value) {
    hidden.set(this, String(value));
    Object.freeze(this);
  }
  reveal() { return hidden.get(this); }
  toString() { return HIDDEN; }
  toJSON() { return HIDDEN; }
  [Symbol.toPrimitive]() { return HIDDEN; }
  [inspect.custom]() { return HIDDEN; }
}

// ---- Keys --------------------------------------------------------------------
function assertKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new VaultError('The master key must be exactly 32 bytes.');
}

// Makes a 32-byte key from a passphrase and a salt (scrypt, slow on purpose).
export function deriveMasterKey(passphrase, salt) {
  if (typeof passphrase !== 'string' || passphrase.length < 8) throw new VaultError('The passphrase must be at least 8 characters.');
  const saltBuf = Buffer.isBuffer(salt) ? salt : Buffer.from(String(salt ?? ''), 'utf8');
  if (saltBuf.length < 16) throw new VaultError('The salt must be at least 16 bytes.');
  return scryptSync(passphrase, saltBuf, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
}

function insideGitRepo(dir) {
  let current = path.resolve(dir);
  for (;;) {
    if (fs.existsSync(path.join(current, '.git'))) return true;
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

// A key kept in a file of its own. The file is created once with 32 random bytes
// (written as hex). It must live OUTSIDE any git project so it is never committed.
export function createKeyFileProvider(file, { fsImpl = fs } = {}) {
  if (typeof file !== 'string' || file.length === 0) throw new VaultError('A key file path is needed.');
  const full = path.resolve(file);
  if (insideGitRepo(path.dirname(full))) throw new VaultError('The key file must be outside any git project folder.');
  return Object.freeze({
    path: full,
    getKey() {
      fsImpl.mkdirSync(path.dirname(full), { recursive: true });
      try {
        fsImpl.writeFileSync(full, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
      } catch (error) {
        if (error?.code !== 'EEXIST') throw new VaultError('The key file could not be created.');
      }
      const text = String(fsImpl.readFileSync(full, 'utf8')).trim();
      if (!/^[0-9a-f]{64}$/i.test(text)) throw new VaultError('The key file is damaged (it should hold 64 hex characters).');
      return Buffer.from(text, 'hex');
    },
  });
}

// ---- Encryption helpers ------------------------------------------------------
function seal(key, aad, plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}

function open(key, aad, record) {
  try {
    if (!record || typeof record !== 'object') throw new Error('shape');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'base64'));
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(record.ct, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    throw new VaultError('The vault could not be opened: wrong key, or the file was changed.');
  }
}

const aadFor = (connectorId, name) => `${connectorId}\u0000${name}`;

function checkIds(connectorId, name) {
  if (typeof connectorId !== 'string' || !ID.test(connectorId)) throw new VaultError('Bad connector id.');
  if (name !== undefined && (typeof name !== 'string' || !NAME.test(name))) throw new VaultError('Bad record name.');
}

// ---- The vault ---------------------------------------------------------------
export function createVault({ file, masterKey, now = Date.now, fsImpl = fs } = {}) {
  if (typeof file !== 'string' || file.length === 0) throw new VaultError('A vault file path is needed.');
  assertKey(masterKey);
  let key = Buffer.from(masterKey);
  const full = path.resolve(file);

  function writeAtomic(data) {
    fsImpl.mkdirSync(path.dirname(full), { recursive: true });
    const tmp = `${full}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
    try {
      fsImpl.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
      fsImpl.renameSync(tmp, full);
    } catch {
      try { fsImpl.rmSync(tmp, { force: true }); } catch { /* nothing more to do */ }
      throw new VaultError('The vault file could not be written. The old file was kept.');
    }
  }

  function load() {
    let data;
    try { data = JSON.parse(fsImpl.readFileSync(full, 'utf8')); } catch { throw new VaultError('The vault file could not be read.'); }
    if (!data || typeof data !== 'object' || data.version !== FORMAT_VERSION || typeof data.records !== 'object' || data.records === null) {
      throw new VaultError('The vault file has an unknown format or version.');
    }
    if (open(key, 'vault-check', data.check) !== CHECK_TEXT) throw new VaultError('The vault could not be opened: wrong key, or the file was changed.');
    return data;
  }

  if (!fsImpl.existsSync(full)) writeAtomic({ version: FORMAT_VERSION, check: seal(key, 'vault-check', CHECK_TEXT), records: {} });
  load(); // fails now (not later) when the key is wrong

  function readRecord(data, connectorId, name) {
    const record = data.records[`${connectorId}/${name}`];
    if (!record) return null;
    let payload;
    try { payload = JSON.parse(open(key, aadFor(connectorId, name), record)); } catch (error) {
      if (error instanceof VaultError) throw error;
      throw new VaultError('A vault record is damaged.');
    }
    return payload;
  }

  return Object.freeze({
    set(connectorId, name, value, meta = {}) {
      checkIds(connectorId, name);
      if (typeof value !== 'string' || value.length === 0 || value.length > 65536) throw new VaultError('A secret must be a text between 1 and 65536 characters.');
      const data = load();
      const old = readRecord(data, connectorId, name);
      const stamp = now();
      const payload = { value, meta: JSON.parse(JSON.stringify(meta ?? {})), createdAt: old?.createdAt ?? stamp, updatedAt: stamp };
      data.records[`${connectorId}/${name}`] = seal(key, aadFor(connectorId, name), JSON.stringify(payload));
      writeAtomic(data);
    },
    get(connectorId, name) {
      checkIds(connectorId, name);
      const payload = readRecord(load(), connectorId, name);
      return payload ? new Secret(payload.value) : null;
    },
    has(connectorId, name) {
      checkIds(connectorId, name);
      return Object.hasOwn(load().records, `${connectorId}/${name}`);
    },
    delete(connectorId, name) {
      checkIds(connectorId, name);
      const data = load();
      const existed = Object.hasOwn(data.records, `${connectorId}/${name}`);
      if (existed) { delete data.records[`${connectorId}/${name}`]; writeAtomic(data); }
      return existed;
    },
    // Names and harmless details only. Never a secret value.
    list(connectorId) {
      if (connectorId !== undefined) checkIds(connectorId);
      const data = load();
      const out = [];
      for (const id of Object.keys(data.records).sort()) {
        const [cid, name] = id.split('/');
        if (connectorId !== undefined && cid !== connectorId) continue;
        const payload = readRecord(data, cid, name);
        out.push({ connectorId: cid, name, meta: payload.meta, createdAt: payload.createdAt, updatedAt: payload.updatedAt });
      }
      return out;
    },
    // Re-encrypts every record under a new key. The old key stops working.
    rotate(newKey) {
      assertKey(newKey);
      const data = load();
      const next = { version: FORMAT_VERSION, check: seal(newKey, 'vault-check', CHECK_TEXT), records: {} };
      for (const id of Object.keys(data.records)) {
        const [cid, name] = id.split('/');
        const plain = open(key, aadFor(cid, name), data.records[id]);
        next.records[id] = seal(newKey, aadFor(cid, name), plain);
      }
      writeAtomic(next);
      key = Buffer.from(newKey);
    },
    toJSON: () => HIDDEN,
    toString: () => HIDDEN,
    [inspect.custom]: () => HIDDEN,
  });
}
