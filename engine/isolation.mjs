// Is this computer cut off from every network? Stage 1 may start Claude Code only
// if it is. The check reads Windows settings and sends nothing. If anything cannot
// be read, the answer is "not verified".
//
// There are two rules. On an ordinary computer: no default route and no connected
// adapter. Inside Windows Sandbox, which has no adapter at all when networking is
// disabled, a stricter rule applies: nothing but the loopback may exist.

import { execFile } from 'node:child_process';
import { connect as openConnection } from 'node:net';
import { userInfo } from 'node:os';
import path from 'node:path';

export const SANDBOX_USER = 'WDAGUtilityAccount';
const UNKNOWN = ['the network state could not be verified'];

const SCRIPT = `$ErrorActionPreference = 'Stop'
$routes = @(Get-NetRoute)
$adapters = @(Get-NetAdapter -Physical)
@{
  routes = $routes.Count
  defaultRoutes = @($routes | Where-Object { $_.DestinationPrefix -eq '0.0.0.0/0' -or $_.DestinationPrefix -eq '::/0' }).Count
  adapters = $adapters.Count
  connected = @($adapters | Where-Object { $_.Status -eq 'Up' } | ForEach-Object { $_.Name })
} | ConvertTo-Json -Compress`;

export const SANDBOX_SCRIPT = `$ErrorActionPreference = 'Stop'
@{
  adapters = @(Get-NetAdapter).Count
  routes = @(Get-NetRoute | ForEach-Object { @{ to = $_.DestinationPrefix; if = $_.ifIndex } })
  addresses = @(Get-NetIPAddress | ForEach-Object { @{ ip = $_.IPAddress; if = $_.ifIndex } })
} | ConvertTo-Json -Depth 3 -Compress`;

export function readWindows(script = SCRIPT, timeout = 30_000) {
  const program = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve, reject) => {
    execFile(program, ['-NoProfile', '-NonInteractive', '-Command', script], { timeout, windowsHide: true },
      (error, output) => (error ? reject(error) : resolve(output)));
  });
}

const isLoopback = (address) => address === '::1' || /^127\./.test(address);

// Every address and every route must belong to the loopback.
export function sandboxProblems(state) {
  if (!Number.isInteger(state?.adapters) || !state.routes?.length || !state.addresses?.length) return UNKNOWN;
  const loopback = new Set(state.addresses.filter((a) => isLoopback(a.ip)).map((a) => a.if));
  if (!loopback.size) return UNKNOWN;
  const problems = [];
  if (state.adapters !== 0) problems.push('a network adapter exists');
  if (state.addresses.some((a) => !isLoopback(a.ip))) problems.push('a non-loopback address exists');
  if (state.routes.some((r) => r.to === '0.0.0.0/0' || r.to === '::/0')) problems.push('a default route exists');
  if (state.routes.some((r) => !loopback.has(r.if))) problems.push('a route leaves through something else than the loopback');
  return problems;
}

// A second, independent proof. Used only after every check above passed, so no
// packet can leave. 192.0.2.1 is reserved for documentation: it is nobody.
export function testConnection(connect = openConnection) {
  return new Promise((resolve) => {
    const socket = connect({ host: '192.0.2.1', port: 9 });
    const finish = (problems) => { socket.destroy(); resolve(problems); };
    socket.setTimeout(3000, () => finish(['the test connection got no clear refusal']));
    socket.on('connect', () => finish(['a test connection succeeded']));
    socket.on('error', (error) => finish(error.code === 'ENETUNREACH'
      ? [] : [`the test connection gave ${error.code}`]));
  });
}

// An empty list means: verified as cut off.
export async function networkProblems(read, platform = process.platform, {
  user = userInfo().username, test = testConnection,
} = {}) {
  if (platform !== 'win32') return UNKNOWN;
  const sandbox = user === SANDBOX_USER;
  let state;
  try {
    state = JSON.parse(await (read ?? (() => (sandbox ? readWindows(SANDBOX_SCRIPT, 120_000) : readWindows(SCRIPT))))());
  } catch {
    return UNKNOWN;
  }
  if (sandbox) {
    const found = sandboxProblems(state);
    return found.length ? found : test();
  }
  if (!(state?.routes > 0) || !(state.adapters > 0)
    || !Number.isInteger(state.defaultRoutes) || !Array.isArray(state.connected)) return UNKNOWN;
  const problems = [];
  if (state.defaultRoutes) problems.push('a route to the internet exists');
  if (state.connected.length) problems.push(`a network adapter is connected (${state.connected.join(', ')})`);
  return problems;
}
