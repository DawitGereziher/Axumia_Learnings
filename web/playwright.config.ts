import { defineConfig, devices } from '@playwright/test';

// Accessibility checks of the public pages (phase 6, X-03). The web app is built with
// NEXT_PUBLIC_API_URL pointing at the fixture API, so no backend is needed:
//   NEXT_PUBLIC_API_URL=http://localhost:4010 npm run build && npm run test:a11y
const WEB_PORT = 3100;
const API_PORT = 4010;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    locale: 'en-US',
    timezoneId: 'Africa/Addis_Ababa',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node e2e/fixture-api.mjs',
      port: API_PORT,
      env: { E2E_API_PORT: String(API_PORT), E2E_WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `npx next start -p ${WEB_PORT}`,
      port: WEB_PORT,
      env: { API_INTERNAL_URL: `http://localhost:${API_PORT}`, SITE_URL: `http://localhost:${WEB_PORT}` },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
