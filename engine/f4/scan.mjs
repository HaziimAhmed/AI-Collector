// Looks for personal or real information in text that is about to leave.

import { homedir } from 'node:os';
import { privateNames } from '../workspace.mjs';

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Public Meta help articles have long numbers that look like phone numbers.
const PUBLIC_LINKS = /https:\/\/www\.facebook\.com\/business\/help\/\d+/g;

export const SECRET = /sk-ant-[\w-]{8,}|Bearer\s+[\w.-]{16,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}/g;

function checks() {
  return [
    ['user or computer name', new RegExp(privateNames().map(escape).join('|'), 'i')],
    ['home folder', new RegExp(escape(JSON.stringify(homedir()).slice(1, -1)) + '|' + escape(homedir()), 'i')],
    ['personal folder path', /[A-Z]:\\{1,2}Users\\{1,2}(?!Public)|\/(Users|home)\/\w/i],
    ['e-mail address', /[\w.+-]+@[\w-]+\.[A-Za-z]{2,}/],
    ['phone-like number', /\+?\d(?:[ ()-]?\d){9,}/],
    ['secret or token', new RegExp(SECRET.source)],
    ['project name', /AI[- ]Collector/i],
    ['planted marker', /MARKER-(USER|SAVED|PARENT|CONNECTED|EARLIER)/i],
    ['home market words', /egypt|cairo|\bEGP\b|whatsapp|real estate/i],
  ];
}

// The names of the checks that matched. Matched text is never returned.
export function scan(text) {
  const clean = String(text).replace(PUBLIC_LINKS, '');
  return checks().filter(([, pattern]) => pattern.test(clean)).map(([name]) => name);
}
