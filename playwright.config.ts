import { defineConfig, devices } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Every E2E run gets a brand-new SQLite data directory so tests never depend on
// state left over from a previous run or from manual development.
const dataDir = mkdtempSync(path.join(tmpdir(), "ghostcheck-e2e-data-"));
process.env.GHOSTCHECK_DATA_DIR = dataDir;

const webEnv: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (typeof value === "string") webEnv[key] = value;
}
webEnv.GHOSTCHECK_DATA_DIR = dataDir;

// Optional escape hatch for offline machines that already have a Chromium build
// installed elsewhere: point this at the browser executable instead of running
// `npx playwright install chromium`.
const chromiumExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3123",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1366, height: 900 },
        ...(chromiumExecutable ? { launchOptions: { executablePath: chromiumExecutable } } : {}),
      },
    },
  ],
  webServer: {
    command: `"${process.execPath}" ../../node_modules/next/dist/bin/next start -p 3123 -H 127.0.0.1`,
    cwd: path.resolve(__dirname, "apps", "web"),
    url: "http://127.0.0.1:3123/api/health",
    reuseExistingServer: false,
    timeout: 60_000,
    env: webEnv,
  },
});
