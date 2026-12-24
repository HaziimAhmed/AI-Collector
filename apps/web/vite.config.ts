/// <reference types="vitest/config" />
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// strictPort: Vite never moves quietly to another port. The bridge accepts pages only from
// http://localhost:8080, so a page on 8081 would just fail to connect.
// No port is set here: only "npm run dev" asks for 8080 (package.json), so no other Vite start
// (tests, previews, checks) can land on 8080 by default.
// testTimeout/hookTimeout: some tests start several engine processes and need more than 5 s on a busy computer.
// testTemp: one folder for everything a test run writes, removed at the end (src/test/temp-folder.ts).
const testTemp = path.join(tmpdir(), `aic-tests-${process.pid}`);

export default defineConfig({
  server: { host: 'localhost', strictPort: true },
  preview: { host: 'localhost', strictPort: true },
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  test: {
    environment: 'jsdom',
    globals: true,
    globalSetup: ['./src/test/temp-folder.ts'],
    setupFiles: ['./src/test/setup.ts'],
    env: { TEMP: testTemp, TMP: testTemp, TMPDIR: testTemp },
    css: false,
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
