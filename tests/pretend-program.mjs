// A stand-in for the Claude Code program. It records everything each started
// process was given, and does what the test tells it to.

import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { readFileSync } from 'node:fs';

const after = (args, flag) => args[args.indexOf(flag) + 1];
let id = 0;

export const tool = (name, input) => {
  id += 1;
  return { type: 'assistant', message: { id: `m${id}`, content: [{ type: 'tool_use', name, id: `t${id}`, input }] } };
};
export const found = (content) => ({ type: 'user', message: { content: [{ type: 'tool_result', content }] } });
export const search = (query, content = '') => [tool('WebSearch', { query }), found(content)];

// "act(call, number)" returns { steps, reply }. A search call that says nothing
// about steps makes exactly the search it was asked for.
export function pretendProgram(act = () => ({}), log = []) {
  return (command, args, options) => {
    const tools = after(args, '--tools').split(',').filter(Boolean);
    const instructions = readFileSync(after(args, '--system-prompt-file'), 'utf8');
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.kill = () => {};
    child.stdin = {
      end(message) {
        const call = { tools, message, args, instructions, command, env: options.env };
        call.searcher = tools.includes('WebSearch');
        log.push(call);
        const { steps = call.searcher ? search(message) : [], reply = {} } = act(call, log.length);
        const events = [
          { type: 'system', subtype: 'init', tools, mcp_servers: [],
            plugins: [{ name: 'cc-plugin-privacy', path: 'builtin', source: 'cc-plugin-privacy@builtin' }] },
          ...steps,
          { type: 'result', usage: { input_tokens: 10, output_tokens: 10 },
            result: JSON.stringify({ summary: 'ok', points: [], ...reply }) },
        ];
        setImmediate(() => {
          child.stdout.on('end', () => child.emit('close', 0));
          child.stdout.end(events.map((e) => JSON.stringify(e)).join('\n'));
        });
      },
    };
    return child;
  };
}
