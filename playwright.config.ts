import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  workers: 2,
  reporter: 'list',
  webServer: { command: 'node tests/fixtures/server.mjs', url: 'http://localhost:4179/page-a.html', reuseExistingServer: false },
});
