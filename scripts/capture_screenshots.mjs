/**
 * Capture the documentation screenshots from the live product.
 *
 * Requires a completed production build (`npm run build`). Starts the Next.js
 * server on port 3123 against a disposable data directory, scans the checked-in
 * sample repository, and saves PNGs into docs/screenshots/.
 *
 * Usage:
 *   node scripts/capture_screenshots.mjs
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=... node scripts/capture_screenshots.mjs
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "docs", "screenshots");
const SAMPLE_REPO = path.join(ROOT, "tests", "fixtures", "sample-repo");
const DATA_DIR = mkdtempSync(path.join(tmpdir(), "ghostcheck-screenshots-"));
const PORT = 3123;
const WEB_URL = `http://127.0.0.1:${PORT}`;
const NEXT_BIN = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");

mkdirSync(OUT_DIR, { recursive: true });

const server = spawn(process.execPath, [NEXT_BIN, "start", "-p", String(PORT), "-H", "127.0.0.1"], {
  cwd: path.join(ROOT, "apps", "web"),
  stdio: "pipe",
  env: { ...process.env, GHOSTCHECK_DATA_DIR: DATA_DIR },
});
server.stdout.on("data", (chunk) => process.stdout.write(`[next] ${chunk}`));
server.stderr.on("data", (chunk) => process.stderr.write(`[next] ${chunk}`));

async function waitForServer(timeoutMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${WEB_URL}/api/health`);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error("Next.js server did not become ready.");
}

async function main() {
  await waitForServer();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 });

  await page.goto(WEB_URL);
  await page.getByText("Your AI deserves").first().waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT_DIR, "landing.png") });
  console.log("landing captured");

  await page.goto(`${WEB_URL}/onboarding`);
  await page.locator("#repo-path").fill(SAMPLE_REPO);
  await page.getByRole("button", { name: "Start local scan" }).click();
  await page.waitForURL(/\/scans\/scan-[a-z0-9]+$/, { timeout: 30_000 });
  await page.getByText("Scan completed", { exact: true }).waitFor({ timeout: 45_000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT_DIR, "scan-report.png") });
  console.log("scan report captured");

  await page.getByRole("link", { name: "Review findings" }).click();
  await page.getByText(/Showing \d+ of \d+ findings/).waitFor({ timeout: 20_000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT_DIR, "findings.png") });
  console.log("findings captured");

  await page.locator("table a").first().click();
  await page.getByRole("heading", { name: "Documented instruction" }).waitFor({ timeout: 20_000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT_DIR, "finding-detail.png") });
  console.log("finding detail captured");

  await browser.close();
  console.log(`Screenshots written to ${OUT_DIR}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    if (server.pid) {
      if (process.platform === "win32") {
        spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
      } else {
        server.kill("SIGTERM");
      }
    }
    rmSync(DATA_DIR, { recursive: true, force: true });
    process.exit(process.exitCode ?? 0);
  });
