import { defineConfig, devices } from "@playwright/test";

// Browser tests for the flyover. They run against a production build (`bun run build` first) and
// need WebGL: Metal on macOS, SwiftShader (software) on CI's Linux runners.
const PORT = 3100;
const STRAVA_MOCK_PORT = 3199;
const gl = process.platform === "darwin" ? ["--use-angle=metal"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  timeout: 90_000,
  expect: { timeout: 30_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 720 },
    launchOptions: { args: gl },
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 720 } } }],
  webServer: [
    // A stand-in for Strava, so connecting and importing can be tested without real credentials.
    { command: `bun e2e/strava-mock.ts`, url: `http://localhost:${STRAVA_MOCK_PORT}/api/v3/athlete/activities`, reuseExistingServer: !process.env.CI, env: { MOCK_PORT: String(STRAVA_MOCK_PORT) } },
    {
      command: `bun run start -p ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { STRAVA_CLIENT_ID: "e2e", STRAVA_CLIENT_SECRET: "e2e-secret", STRAVA_BASE_URL: `http://localhost:${STRAVA_MOCK_PORT}` },
    },
  ],
});
