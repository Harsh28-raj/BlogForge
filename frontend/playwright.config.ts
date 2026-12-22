import { defineConfig, devices } from "@playwright/test";

/* The production bundle against the mock API. Both ports are its own, so `npm run dev:mock` can stay open. */
const APP = 4174;
const API = 8011;
const BUNDLE = "node_modules/.cache/e2e";
const reuseExistingServer = !process.env.CI;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${APP}`, trace: "on-first-retry", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node mock/server.mjs",
      env: { PORT: String(API), MOCK_SPEED: "4" },
      url: `http://localhost:${API}/api/v1/health`,
      reuseExistingServer,
    },
    {
      command: `npx vite build --logLevel warn --outDir ${BUNDLE} && npx vite preview --outDir ${BUNDLE} --port ${APP} --strictPort --bypass-lock`,
      env: { VITE_API_BASE_URL: `http://localhost:${API}` },
      url: `http://localhost:${APP}`,
      timeout: 120_000,
      reuseExistingServer,
    },
  ],
});
