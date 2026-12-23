// Input validation for everything the owner types. No outside library needed.

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
// Seven or more digits in a row (allowing spaces, dashes and a leading +): a phone number.
const PHONE = /(?:\+?\d[\s-]?){7,}/;
const SECRET = /(sk-[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{12,}|ghp_[A-Za-z0-9]{20,}|EAA[A-Za-z0-9]{20,}|xox[abp]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,})/;

export function personalDataProblems(text: string, field: string): string[] {
  const out: string[] = [];
  if (EMAIL.test(text)) out.push(`${field} looks like it contains an email address. Remove personal data.`);
  if (PHONE.test(text)) out.push(`${field} looks like it contains a phone number. Remove personal data.`);
  if (SECRET.test(text)) out.push(`${field} looks like it contains an API key or token. Never paste keys into this app.`);
  return out;
}

export function textProblems(value: unknown, field: string, { min = 0, max = 500, required = false } = {}): string[] {
  if (value === undefined || value === null || value === '') return required ? [`${field} is required.`] : [];
  if (typeof value !== 'string') return [`${field} must be text.`];
  const v = value.trim();
  const out: string[] = [];
  if (required && v.length < Math.max(min, 1)) out.push(`${field} is required.`);
  else if (v.length < min) out.push(`${field} must be at least ${min} characters.`);
  if (v.length > max) out.push(`${field} must be at most ${max} characters.`);
  return [...out, ...personalDataProblems(v, field)];
}

export class ValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(problems.join(' '));
    this.name = 'ValidationError';
  }
}

export function assertValid(problems: string[]) {
  if (problems.length) throw new ValidationError(problems);
}
