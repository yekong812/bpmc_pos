import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:3100";
if (!process.env.DATABASE_URL || !process.env.STORAGE_DIR || process.env.APP_URL !== baseURL) {
  throw new Error("Run Playwright via npm run test:e2e to prepare isolated storage.");
}

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    viewport: { width: 1366, height: 768 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npx next dev --hostname 127.0.0.1 --port 3100",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
