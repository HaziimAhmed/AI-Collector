// Reads the permanent foundation (docs/foundation) and builds each agent's
// instructions. Knows nothing about any AI service.

import { readFileSync, readdirSync } from 'node:fs';

const ROOT = new URL('../docs/foundation/', import.meta.url);
const read = (name) => readFileSync(new URL(name, ROOT), 'utf8').replace(/\r\n/g, '\n');

export function parseAgent(text) {
  const [head, ...rest] = text.split('\n\n');
  const settings = Object.fromEntries(head.split('\n').map((line) => {
    const at = line.indexOf(':');
    return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
  }));
  if (!settings.name || !['yes', 'no'].includes(settings.web)) {
    throw new Error('An agent file needs "name" and "web: yes or no".');
  }
  return {
    name: settings.name,
    skills: (settings.skills || '').split(',').map((s) => s.trim()).filter(Boolean),
    web: settings.web === 'yes',
    body: rest.join('\n\n').trim(),
  };
}

export function loadFoundation() {
  const rules = read('rules.md');
  const platformNotes = read('platform-notes.md');
  const formats = read('formats.md');
  const replyFormat = formats.slice(formats.indexOf('## Exact reply of an agent'));
  const agents = new Map();
  for (const file of readdirSync(new URL('agents/', ROOT)).filter((f) => f.endsWith('.md'))) {
    const agent = parseAgent(read(`agents/${file}`));
    const skills = agent.skills.map((name) => read(`skills/${name}.md`)); // throws if missing
    const parts = [rules, agent.body, ...skills];
    if (agent.skills.includes('meta-audience-design')) parts.push(platformNotes);
    parts.push(replyFormat);
    agents.set(agent.name, { ...agent, instructions: parts.join('\n\n') });
  }
  return agents;
}
