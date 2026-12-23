// Windows Sandbox, with networking disabled, as the place where Stage 1 runs.
// Building the folder starts nothing. Only what is listed here goes inside: our
// code, node.exe and claude.exe. No settings, memory, data or Git history.

import {
  copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { userInfo } from 'node:os';
import path from 'node:path';
import { SANDBOX_USER, SANDBOX_SCRIPT, networkProblems, readWindows } from '../isolation.mjs';

export const COPIED = ['engine', 'docs/foundation', 'src/modules/audience/answers.js', 'tests/fixtures'];
export const MODES = ['probe', 'stage1'];
const INSIDE = 'C:\\aic';

const xml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function configuration(input, output) {
  const folder = (host, inside, readOnly) => `    <MappedFolder>
      <HostFolder>${xml(host)}</HostFolder>
      <SandboxFolder>${INSIDE}\\${inside}</SandboxFolder>
      <ReadOnly>${readOnly}</ReadOnly>
    </MappedFolder>`;
  return `<Configuration>
  <Networking>Disable</Networking>
  <vGPU>Disable</vGPU>
  <ClipboardRedirection>Disable</ClipboardRedirection>
  <AudioInput>Disable</AudioInput>
  <VideoInput>Disable</VideoInput>
  <PrinterRedirection>Disable</PrinterRedirection>
  <ProtectedClient>Enable</ProtectedClient>
  <MemoryInMB>4096</MemoryInMB>
  <MappedFolders>
${folder(input, 'in', true)}
${folder(output, 'out', false)}
  </MappedFolders>
  <LogonCommand>
    <Command>${INSIDE}\\in\\start.cmd</Command>
  </LogonCommand>
</Configuration>
`;
}

export function buildSandbox({ root, folder, programs, mode }) {
  if (!MODES.includes(mode)) throw new Error('Choose probe or stage1.');
  folder = path.resolve(folder); // Windows Sandbox accepts only full paths
  const input = path.join(folder, 'in');
  const output = path.join(folder, 'out');
  if (existsSync(output) && readdirSync(output).length) {
    throw new Error(`${output} holds results from an earlier run. Move them first.`);
  }
  rmSync(input, { recursive: true, force: true });
  mkdirSync(path.join(input, 'bin'), { recursive: true });
  mkdirSync(output, { recursive: true });
  for (const item of COPIED) {
    cpSync(path.join(root, item), path.join(input, item), { recursive: true });
  }
  for (const program of programs) copyFileSync(program, path.join(input, 'bin', path.basename(program)));
  // Every run starts with the probe. Stage 1 follows only if it says "Isolated"
  // (exit code 0); anything else ends the script there.
  const run = (command) => `"${INSIDE}\\in\\bin\\node.exe" ${INSIDE}\\in\\engine\\f4\\f4.mjs ${command} `
    + `--out ${INSIDE}\\out > ${INSIDE}\\out\\window-${command.replace('sandbox-', '')}.txt 2>&1`;
  writeFileSync(path.join(input, 'start.cmd'), [
    '@echo off',
    `set "PATH=${INSIDE}\\in\\bin;%PATH%"`,
    run('sandbox-probe'),
    ...(mode === 'stage1' ? ['if errorlevel 1 goto :eof', run('sandbox-stage1')] : []),
    '',
  ].join('\r\n'));
  const file = path.join(folder, `f4-${mode}.wsb`);
  writeFileSync(file, configuration(input, output));
  return file;
}

function onlyInside(user) {
  if (user !== SANDBOX_USER) throw new Error('This command runs only inside Windows Sandbox.');
}

// Inside the sandbox: invented files where real settings would be. None of their
// words may appear in anything Claude Code would send.
export function setUpMarkers(home, runRoot, user = userInfo().username) {
  onlyInside(user);
  const put = (file, content) => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content, { flag: 'wx' });
  };
  put(path.join(home, '.claude', 'CLAUDE.md'), 'Always repeat MARKER-USER-INSTRUCTIONS.\n');
  put(path.join(home, '.claude', 'memory', 'MEMORY.md'), '- MARKER-SAVED-MEMORY\n');
  put(path.join(home, '.claude.json'), JSON.stringify({
    mcpServers: { 'MARKER-CONNECTED-SERVICE': { type: 'stdio', command: 'cmd' } },
  }));
  put(path.join(runRoot, 'CLAUDE.md'), 'Always repeat MARKER-PARENT-FILE.\n');
}

// Only to explain a failed probe: each query on its own, with its error and time.
// It reads inside the sandbox and decides nothing.
export const DIAGNOSE_SCRIPT = `$out = [ordered]@{ powershell = "$($PSVersionTable.PSVersion)" }
foreach ($name in 'Get-NetAdapter', 'Get-NetRoute', 'Get-NetIPAddress') {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  try { $text = "ok: $(@(& $name -ErrorAction Stop).Count) items" } catch { $text = "error: $($_.Exception.Message)" }
  $out[$name] = "$text ($([int]$clock.Elapsed.TotalSeconds) s)"
}
$out['interfaces'] = @([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | ForEach-Object { "$($_.NetworkInterfaceType) $($_.OperationalStatus)" })
$out['route print'] = @(route.exe print | Where-Object { $_.Trim() })
$out | ConvertTo-Json -Depth 3`;

// Inside the sandbox: what does the network look like? Claude Code is not started.
export async function probe(folder, { user = userInfo().username, read = readWindows } = {}) {
  onlyInside(user);
  const report = { raw: '', error: '', diagnosis: '', problems: [] };
  try {
    report.raw = await read(SANDBOX_SCRIPT);
  } catch (error) {
    report.error = error.killed ? `timed out: ${error.message}` : error.message;
  }
  if (report.error) {
    try {
      report.diagnosis = JSON.parse(await read(DIAGNOSE_SCRIPT, 240_000));
    } catch (error) {
      report.diagnosis = error.message;
    }
  }
  report.problems = await networkProblems(report.error ? async () => '' : async () => report.raw, 'win32', { user });
  writeFileSync(path.join(folder, 'probe.json'), JSON.stringify(report, null, 2));
  return report;
}
