import { defineConfig } from "@playwright/test"
import { PORTAL_URL } from "./e2e/support/config"

/**
 * Browser e2e for the customer-scoped data of the portal (acting customer,
 * impersonation, prices-hidden logins). One command: `pnpm test:e2e`
 * (docs/testing/e2e.md). The stack is started by e2e/global-setup.ts.
 */
export default defineConfig({
  testDir: "./e2e/tests",
  globalSetup: "./e2e/global-setup.ts",
  // one shared database and one stack: the specs run in order, one at a time
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  outputDir: "test-results",
  use: {
    baseURL: PORTAL_URL,
    // the PWA service worker would cache documents between logins
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    viewport: { width: 1440, height: 900 },
    locale: "en-GB",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
})
