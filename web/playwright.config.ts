import { defineConfig, devices } from "@playwright/test";

// These tests use the real contract on Testnet, so they need a connection.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 240_000,
  retries: 1,
  use: {
    baseURL: "http://localhost:4173",
    ...devices["Desktop Chrome"],
    // PW_CHANNEL=chrome uses the installed Chrome instead of downloading one.
    channel: process.env.PW_CHANNEL,
    screenshot: "only-on-failure"
  },
  webServer: {
    command: "npm run build && npm run preview -- --port 4173 --strictPort",
    url: "http://localhost:4173",
    timeout: 120_000
  }
});
