// The guard from the engine, plus masks for things it does not cover: keys,
// tokens and Windows user folders. Every intel module uses this one `redact`.

import * as guard from '../../engine/guard.mjs';

const SECRET = /\bsk-[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._~+/=-]{12,}|\b(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{16,}|\bAKIA[0-9A-Z]{16}\b|AIza[0-9A-Za-z_-]{30,}/g;
const USER_FOLDER = /[A-Za-z]:[\\/]+Users[\\/]+[^\s"'\\/]+(?:[\\/]+[^\s"']*)?|\/(?:home|Users)\/[^\s"'/]+(?:\/[^\s"']*)?/g;

export const { removeUnseenLinks, linksIn } = guard;
export const redact = (text, forbidden) => guard.redact(String(text), forbidden)
  .replace(SECRET, '[secret]').replace(USER_FOLDER, '[path]');
