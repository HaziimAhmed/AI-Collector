// Runs once per test run. Every temporary folder the tests create lands in one folder
// (vite.config.ts points TEMP there), and that folder is removed when the run ends.
import { mkdirSync, rmSync } from 'node:fs';
import type { TestProject } from 'vitest/node';

export default function setup(project: TestProject) {
  const folder = project.config.env.TEMP!;
  mkdirSync(folder, { recursive: true });
  return () => {
    // A file that is still in use stays behind. That is no reason to fail the run.
    try { rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* left in temp */ }
  };
}
