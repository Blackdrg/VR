import { defineConfig } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT || 4173);

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  timeout: 30_000,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || `http://localhost:${port}`,
    headless: true,
    ignoreHTTPSErrors: true,
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: "npm run start",
        port,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
        env: {
          PORT: String(port),
          NODE_ENV: "test",
          SKIP_ENV_VALIDATION: "1",
          DEV_AUTH_BYPASS: "1",
        },
      },
});
