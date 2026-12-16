import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90000,
  expect: { timeout: 10000 },
  workers: 1,
  use: {
    baseURL: "http://localhost:5173",
    headless: true,
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:5173/demo/",
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
    env: {
      ADMIN_SECRET: "e2e-local-password",
      SQLITE_PATH: "../../data/e2e.sqlite",
    },
  },
  reporter: "list",
});
