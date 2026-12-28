import { defineConfig, devices } from '@playwright/test'

/**
 * Local runner for the overflow-guard spec on a dedicated port.
 * CI uses the main playwright.config.ts (port 3000).
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'overflow-guard.spec.ts',
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:3210',
    trace: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run start -- -p 3210',
    url: 'http://localhost:3210',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
