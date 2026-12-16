import { test, expect, type Page } from "@playwright/test";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import type { Finding, ScanReport } from "@ghostcheck/shared";

test.describe.configure({ mode: "serial" });

const fixturesRoot = path.resolve(__dirname, "..", "fixtures");

let workDir = "";
let sampleRepo = "";
let cleanRepo = "";
let scanId = "";
let repoId = "";
let rescanId = "";
let autoFindingId = "";
let manualFindingId = "";

async function waitForScanUrl(page: Page, previous?: string): Promise<string> {
  await page.waitForURL((url) => {
    const match = /\/scans\/(scan-[a-z0-9]+)$/.exec(url.pathname);
    return Boolean(match) && match![1] !== previous;
  });
  const id = /\/scans\/(scan-[a-z0-9]+)$/.exec(new URL(page.url()).pathname)![1]!;
  return id;
}

async function waitForCompletedScan(page: Page): Promise<void> {
  await expect(page.getByText("Scan completed", { exact: true })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("link", { name: "Download JSON report" })).toBeVisible({ timeout: 45_000 });
}

test.beforeAll(() => {
  workDir = mkdtempSync(path.join(tmpdir(), "ghostcheck-e2e-fixtures-"));
  sampleRepo = path.join(workDir, "sample-repo");
  cleanRepo = path.join(workDir, "clean-repo");
  cpSync(path.join(fixturesRoot, "sample-repo"), sampleRepo, { recursive: true });
  cpSync(path.join(fixturesRoot, "clean-repo"), cleanRepo, { recursive: true });
});

test.afterAll(() => {
  if (workDir) rmSync(workDir, { recursive: true, force: true });
});

test("landing page and onboarding show real UI with required security headers", async ({ page, request }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByText("Your AI deserves").first()).toBeVisible();
  expect(response?.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response?.headers()["x-frame-options"]).toBe("DENY");
  expect(response?.headers()["x-powered-by"]).toBeUndefined();

  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  const body = (await health.json()) as { status: string; product: string; database: { reachable: boolean } };
  expect(body).toMatchObject({ status: "ok", product: "ghostcheck", database: { reachable: true } });
});

test("local scan rejects an invalid path in the UI, then scans the sample repository to completion", async ({ page }) => {
  await page.goto("/onboarding");
  await expect(page.getByRole("heading", { name: "Scan a repository" })).toBeVisible();

  await page.locator("#repo-path").fill(path.join(workDir, "no-such-repository"));
  await page.getByRole("button", { name: "Start local scan" }).click();
  await expect(page.locator('div[role="alert"]').filter({ hasText: /not exist|directory|path/i })).toContainText(/not exist|directory|path/i);
  await expect(page).toHaveURL(/\/onboarding$/);

  await page.locator("#repo-path").fill(sampleRepo);
  await page.getByRole("button", { name: "Start local scan" }).click();
  scanId = await waitForScanUrl(page);
  await waitForCompletedScan(page);

  await expect(page.getByRole("heading", { name: "sample-repo", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Findings by severity" })).toBeVisible();
  await expect(page.getByText("Semantic/LLM analysis")).toBeVisible();
  await expect(page.getByText("Checks that did not run, and limits")).toBeVisible();
  const repoHref = await page.getByRole("link", { name: "Repository", exact: true }).getAttribute("href");
  repoId = repoHref!.split("/").pop()!;

  const reportResponse = await page.request.get(`/api/scans/${scanId}/report`);
  expect(reportResponse.status()).toBe(200);
  expect(reportResponse.headers()["content-type"] ?? "").toContain("application/json");
  const report = (await reportResponse.json()) as ScanReport;
  expect(report.summary.findings).toBe(14);
  expect(report.summary.findingsBySeverity).toMatchObject({ CRITICAL: 2, WARNING: 11, NOTICE: 1, INFORMATION: 0 });
  expect(report.semantic.status).toBe("not_run");

  const auto = report.findings.find((f) => f.ruleId === "package-manager-mismatch" && f.filePath === "AGENTS.md" && f.lineStart === 3 && f.suggestedCorrection.operation === "replace-line");
  expect(auto, "expected an automatically correctable package-manager finding").toBeTruthy();
  autoFindingId = auto!.id;
  const manual = report.findings.find((f) => f.ruleId === "contradictory-requirement");
  expect(manual).toBeTruthy();
  manualFindingId = manual!.id;

  const download = await page.request.get(`/api/scans/${scanId}/report?download=1`);
  expect(download.status()).toBe(200);
  expect(download.headers()["content-disposition"] ?? "").toContain("attachment");
  expect(((await download.json()) as ScanReport).scanId).toBe(scanId);

  await page.getByRole("link", { name: "Review findings" }).click();
  await expect(page).toHaveURL(new RegExp(`/scans/${scanId}/findings$`));
  await expect(page.getByText("Showing 14 of 14 findings")).toBeVisible();
  await page.locator(`a[href="/scans/${scanId}/findings/${autoFindingId}"]`).last().click();
  await expect(page).toHaveURL(new RegExp(`/scans/${scanId}/findings/${autoFindingId}$`));
  await expect(page.getByRole("heading", { name: "Documented instruction" })).toBeVisible();
});

test("automatic correction can be reviewed, accepted and exported as an applicable patch", async ({ page }) => {
  await page.goto(`/scans/${scanId}/findings/${autoFindingId}`);
  await expect(page.getByRole("heading", { name: "Suggested correction" })).toBeVisible();
  await expect(page.getByText("automatic patch available", { exact: true })).toBeVisible();
  await expect(page.locator("pre").filter({ hasText: "Use npm to install dependencies and run scripts." }).first()).toBeVisible();
  await expect(page.locator("pre").filter({ hasText: "Use pnpm to install dependencies and run scripts." }).first()).toBeVisible();
  await expect(page.getByText("No review actions have been recorded for this finding.")).toBeVisible();

  await page.locator("#review-note").fill("migrated to pnpm");
  await page.getByRole("button", { name: "Accept finding" }).click();
  await expect(page.getByRole("status")).toContainText("Its automatic correction is now included in the exported patch.");
  await expect(page.getByRole("link", { name: "Download patch" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Accept finding" })).toBeDisabled();
  await expect(page.locator("#review-note")).toHaveValue("migrated to pnpm");
  await expect(page.getByText(/accepted · #\d+/)).toBeVisible();

  const [patchDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download patch" }).click(),
  ]);
  const patchPath = await patchDownload.path();
  expect(patchPath, "download path should be available locally").toBeTruthy();
  const patchText = readFileSync(patchPath!, "utf8");
  expect(patchDownload.suggestedFilename()).toMatch(/\.patch$/);
  expect(patchText).toContain("diff --git a/AGENTS.md b/AGENTS.md");
  expect(patchText).toContain("-Use npm to install dependencies and run scripts.");
  expect(patchText).toContain("+Use pnpm to install dependencies and run scripts.");
  expect(patchText).not.toContain("diff --git a/CLAUDE.md b/CLAUDE.md");
  expect(patchText).not.toContain("diff --git a/README.md b/README.md");

  // A manual correction can also be accepted, but it must not leak into the patch.
  await page.goto(`/scans/${scanId}/findings/${manualFindingId}`);
  await expect(page.getByText("manual correction only", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Accept finding" }).click();
  await expect(page.getByRole("status")).toContainText("The suggested correction is manual, so the patch export will not modify this file.");
  const secondDownload = await page.getByRole("link", { name: "Download patch" }).getAttribute("href");
  expect(secondDownload).toBe(`/api/scans/${scanId}/patch`);
  const patchResponse = await page.request.get(secondDownload!);
  expect(patchResponse.status()).toBe(200);
  const secondPatch = await patchResponse.text();
  expect(secondPatch).toContain("diff --git a/AGENTS.md b/AGENTS.md");
  expect(secondPatch).not.toContain("diff --git a/CLAUDE.md b/CLAUDE.md");
  expect(Number(patchResponse.headers()["x-patch-corrections"] ?? "0")).toBeGreaterThanOrEqual(1);
  expect(Number(patchResponse.headers()["x-patch-skipped"] ?? "0")).toBeGreaterThanOrEqual(1);

  await page.goto(`/scans/${scanId}/findings`);
  await expect(page.getByText("Showing 14 of 14 findings · 2 accepted · 0 rejected · 12 unverified")).toBeVisible();
});

test("instruction explorer and repository graph render real scan data", async ({ page }) => {
  await page.goto(`/scans/${scanId}/instructions`);
  await expect(page.getByText("Instruction explorer").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Extracted instructions" })).toBeVisible();
  await expect(page.getByText("Use npm to install dependencies and run scripts.").first()).toBeVisible();

  await page.getByRole("link", { name: /CLAUDE\.md/ }).first().click();
  await expect(page).toHaveURL(/file=CLAUDE\.md/);
  await expect(page.getByText("Format source files with").first()).toBeVisible();

  await page.goto(`/scans/${scanId}/graph`);
  await expect(page.getByText("Repository graph").first()).toBeVisible();
  await expect(page.getByRole("img", { name: /Repository graph showing \d+ nodes and \d+ edges/ })).toBeVisible();
  await page.getByRole("button", { name: "Instruction files: AGENTS.md" }).click();
  await expect(page.getByRole("heading", { name: "Node inspector" })).toBeVisible();
  await expect(page.locator("h3").filter({ hasText: /^AGENTS\.md$/ })).toBeVisible();
});

test("rescanning the same repository and comparing scans reports persisting findings", async ({ page }) => {
  await page.goto(`/scans/${scanId}`);
  await waitForCompletedScan(page);
  await page.getByRole("link", { name: "Repository", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/repos/${repoId}$`));
  await expect(page.getByRole("heading", { name: "Scan history" })).toBeVisible();

  await page.getByRole("button", { name: "Rescan repository" }).click();
  rescanId = await waitForScanUrl(page, scanId);
  await waitForCompletedScan(page);
  const rescanReport = (await (await page.request.get(`/api/scans/${rescanId}/report`)).json()) as ScanReport;
  expect(rescanReport.summary.findings).toBe(14);
  expect(rescanReport.scanId).not.toBe(scanId);

  await page.goto(`/compare?base=${scanId}&target=${rescanId}`);
  await expect(page.getByRole("heading", { name: "Compare finding sets" })).toBeVisible();
  await expect(page.getByText(/0 new · 0 resolved · 14 persisting/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Persisting findings" })).toBeVisible();
  await expect(page.getByText("No new findings appeared in the target scan.")).toBeVisible();
  await expect(page.getByText("No findings from the base scan disappeared in the target scan.")).toBeVisible();

  await page.goto("/compare");
  await page.locator("#base").selectOption(scanId);
  await page.locator("#target").selectOption(rescanId);
  await page.getByRole("button", { name: "Compare" }).click();
  await expect(page).toHaveURL(new RegExp(`base=${scanId}.*target=${rescanId}`));
  await expect(page.getByText(/0 new · 0 resolved · 14 persisting/)).toBeVisible();

  await page.goto(`/repos/${repoId}`);
  await expect(page.getByText("2 of 2")).toBeVisible();
  await expect(page.getByRole("link", { name: "Compare scans" })).toBeVisible();
});

test("configuration page saves, persists across reloads and resets to defaults", async ({ page }) => {
  await page.goto("/config");
  await expect(page.getByRole("heading", { name: "Scan defaults for this instance" })).toBeVisible();
  const duplicateRule = page.getByLabel("Enable rule duplicate-instruction");
  await expect(duplicateRule).toBeChecked();
  await expect(page.locator("#maxFiles")).toHaveValue("5000");

  await duplicateRule.uncheck();
  await page.locator("#maxFiles").fill("1234");
  await page.getByRole("button", { name: "Save configuration" }).click();
  await expect(page.getByRole("status")).toContainText("Configuration saved at");

  await page.reload();
  await expect(page.getByLabel("Enable rule duplicate-instruction")).not.toBeChecked();
  await expect(page.locator("#maxFiles")).toHaveValue("1234");
  const saved = (await (await page.request.get("/api/config")).json()) as { config: { disabledRules: string[]; maxFiles: number } };
  expect(saved.config.disabledRules).toContain("duplicate-instruction");
  expect(saved.config.maxFiles).toBe(1234);

  await page.getByRole("button", { name: "Reset to defaults" }).click();
  await expect(page.getByRole("status")).toContainText("Configuration saved at");
  await page.reload();
  await expect(page.getByLabel("Enable rule duplicate-instruction")).toBeChecked();
  await expect(page.locator("#maxFiles")).toHaveValue("5000");
});

test("ZIP upload scans an archive without Git history and shows the zero-finding state", async ({ page }) => {
  const zipPath = path.join(workDir, "clean-upload.zip");
  const zip = new AdmZip();
  zip.addLocalFolder(cleanRepo);
  zip.writeZip(zipPath);

  await page.goto("/onboarding");
  await page.getByRole("tab", { name: "Upload ZIP archive" }).click();
  await page.locator("#repo-zip").setInputFiles(zipPath);
  await page.getByRole("button", { name: "Upload and scan archive" }).click();
  const zipScanId = await waitForScanUrl(page);
  await waitForCompletedScan(page);
  await expect(page.getByText("Not inspected").first()).toBeVisible();

  const report = (await (await page.request.get(`/api/scans/${zipScanId}/report`)).json()) as ScanReport;
  expect(report.sourceType).toBe("zip");
  expect(report.git.enabled).toBe(false);
  expect(report.summary.findings).toBe(0);
  expect(report.findings).toEqual([]);

  await page.getByRole("link", { name: "Review findings" }).click();
  await expect(page.getByRole("heading", { name: "No findings" })).toBeVisible();
  await expect(page.getByText("Showing 0 of 0 findings")).toBeVisible();
});

test("unknown scan pages return a 404 page", async ({ page }) => {
  const response = await page.goto("/scans/scan-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "That page could not be found" })).toBeVisible();
  const api = await page.request.get("/api/scans/scan-does-not-exist");
  expect(api.status()).toBe(404);
});

// Keep the imported Finding type referenced for editors that strip unused types.
export type { Finding };
