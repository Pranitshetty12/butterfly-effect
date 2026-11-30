import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 1,
  reporter: [['list']],
  // CHANNEL=chrome measures with the installed browser and a real graphics card.
  use: { ...(process.env.CHANNEL ? { channel: process.env.CHANNEL, headless: process.env.HEADED === undefined } : {}), baseURL: 'http://localhost:4411', trace: 'retain-on-failure', permissions: ['clipboard-read', 'clipboard-write'] },
  webServer: {
    command: 'node --no-warnings ../api/src/server.ts',
    url: 'http://localhost:4411/api/reports',
    env: { PORT: '4411', BUTTERFLY_DATA: '../../.butterfly/e2e' },
    reuseExistingServer: !process.env.CI,
  },
});
