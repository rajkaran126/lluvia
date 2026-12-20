import { defineConfig, devices } from "@playwright/test";

/**
 * Browser end-to-end smoke tests (spec §44). They run against the local stack in demo mode: the API on SQLite with
 * the development-only demo account, and the web app without Supabase. Locally the running dev servers are reused
 * and the installed Microsoft Edge is used; CI starts both servers and installs Chromium.
 */
const CI = !!process.env.CI;
const python = process.env.E2E_PYTHON ?? (process.platform === "win32" ? ".venv\\Scripts\\python" : "python");

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: CI ? 1 : 0,
  reporter: CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    channel: CI ? undefined : (process.env.E2E_CHANNEL ?? "msedge"),
  },
  webServer: [
    {
      command: `${python} -m uvicorn app.main:app --port 8000`,
      cwd: "apps/api",
      url: "http://localhost:8000/api/v1/health",
      reuseExistingServer: !CI,
      timeout: 120_000,
      env: {
        APP_ENV: "development", AUTH_DEV_BYPASS: "true", DEV_AUTO_SEED: "true",
        DATABASE_URL: "sqlite+aiosqlite:///./e2e.db", CORS_ORIGINS: "http://localhost:3000",
      },
    },
    {
      command: "pnpm --filter @lluvia/web dev",
      url: "http://localhost:3000",
      reuseExistingServer: !CI,
      timeout: 180_000,
      env: { NEXT_PUBLIC_API_BASE_URL: "http://localhost:8000/api/v1" },
    },
  ],
});
