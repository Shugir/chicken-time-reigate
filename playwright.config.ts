import { defineConfig, devices } from '@playwright/test'

const PORT = Number(process.env.PORT ?? 3000)
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`

// Signs the links in marketing-consent.spec.ts. The web server started below inherits it.
process.env.UNSUBSCRIBE_SECRET ??= 'local-e2e-only'

/**
 * E2E config.
 *
 * The suite runs against the LOCAL stack only (AGENTS.md): the dev server and
 * the local Supabase instance. It never targets a deployed URL unless
 * PLAYWRIGHT_BASE_URL is set explicitly.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list']],
  timeout: 60_000,
  expect: { timeout: 15_000 },

  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },

  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 } } },
    { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 375, height: 812 } } },
  ],

  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        // `E2E_WEB_COMMAND` lets the suite run against a production build
        // (`npx next build && npx next start`) instead of `next dev`. Dev mode
        // compiles per request and, on this filesystem, produced 60s timeouts
        // that had nothing to do with the code under test.
        command: process.env.E2E_WEB_COMMAND ?? 'npm run dev',
        url: BASE_URL,
        // Reusing a server is convenient against `next dev` but dangerous against
        // a build: it would silently test whatever process already holds the port.
        reuseExistingServer: process.env.E2E_WEB_COMMAND ? false : true,
        timeout: 180_000,
      },
})
