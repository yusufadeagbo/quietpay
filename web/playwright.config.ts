import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";

import { defineConfig, devices } from "@playwright/test";

// Node gives up on a connection after a quarter of a second, which slow lines need more of.
setDefaultAutoSelectFamilyAttemptTimeout(5000);

// SITE_URL tests a deployed copy instead of a local build.
const site = process.env.SITE_URL;

// These tests use the real contract on Testnet, so they need a connection.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 300_000,
  retries: 1,
  workers: 2,
  fullyParallel: true,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: site ?? "http://localhost:4173",
    // PW_CHANNEL=chrome uses the installed Chrome instead of downloading one.
    channel: process.env.PW_CHANNEL,
    screenshot: "only-on-failure"
  },
  webServer: site
    ? undefined
    : {
        command: "npm run build && npm run preview -- --port 4173 --strictPort",
        url: "http://localhost:4173",
        timeout: 120_000
      }
});
