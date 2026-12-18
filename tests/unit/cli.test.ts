import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { ScanReport } from "@ghostcheck/shared";
import { GhostcheckStore } from "@ghostcheck/core";
import { copyFixture, makeTempDir, productRoot, removeDir } from "./helpers.js";

const cliEntry = join(productRoot, "apps", "cli", "dist", "index.js");
const dirs: string[] = [];

afterEach(() => {
  while (dirs.length > 0) removeDir(dirs.pop()!);
});

function tempDir(prefix: string): string {
  const dir = makeTempDir(prefix);
  dirs.push(dir);
  return dir;
}

function runCli(args: string[], cwd = productRoot): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [cliEntry, ...args], {
    cwd,
    encoding: "utf8",
    timeout: 60_000,
    env: { ...process.env, NO_COLOR: "1" },
  });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("ghostcheck CLI", () => {
  it("prints version and help information", () => {
    const version = runCli(["version"]);
    expect(version.status).toBe(0);
    const parsed = JSON.parse(version.stdout) as { name: string; version: string; schemaVersion: string; node: string };
    expect(parsed).toMatchObject({ name: "ghostcheck", version: "0.1.0", schemaVersion: "1.0" });
    expect(parsed.node).toMatch(/^v\d+/);

    const help = runCli(["--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("ghostcheck scan <path>");
    expect(help.stdout).toContain("ghostcheck compare <base.json> <target.json>");
    expect(help.stdout).toContain("ghostcheck sarif <report.json>");

    const unknown = runCli(["frobnicate"]);
    expect(unknown.status).toBe(64);
    expect(unknown.stderr).toContain("Unknown command 'frobnicate'");
  });

  it("scans a repository as JSON and writes the report and SQLite database to disk", () => {
    const dir = tempDir("cli-scan");
    const out = join(dir, "report.json");
    const db = join(dir, "cli.db");
    const sample = copyFixture("sample-repo");
    const result = runCli(["scan", sample, "--json", "--no-git", "--quiet", "--no-color", "--out", out, "--db", db]);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout) as ScanReport;
    expect(report.schemaVersion).toBe("1.0");
    expect(report.sourceType).toBe("local");
    expect(report.repoName).toBe(basename(sample));
    expect(report.git.enabled).toBe(false);
    expect(report.summary.findings).toBe(14);
    expect(report.summary.findingsBySeverity).toMatchObject({ CRITICAL: 2, WARNING: 11, NOTICE: 1, INFORMATION: 0 });
    expect(report.findings.filter((f) => f.ruleId === "package-manager-mismatch" && f.suggestedCorrection.operation === "replace-line")).toHaveLength(6);

    const onDisk = JSON.parse(readFileSync(out, "utf8")) as ScanReport;
    expect(onDisk.scanId).toBe(report.scanId);
    expect(onDisk.findings.map((f) => f.id)).toEqual(report.findings.map((f) => f.id));

    const store = new GhostcheckStore(db);
    try {
      const persisted = store.getReport(report.scanId);
      expect(persisted?.summary.findings).toBe(14);
      expect(store.listReviewActions(report.scanId)).toEqual([]);
      expect(store.getInstructionSnapshot(report.scanId, "AGENTS.md")).toContain("Use npm to install dependencies");
    } finally {
      store.close();
    }
  });

  it("prints a human-readable report and honors --fail-on thresholds", () => {
    const sample = copyFixture("sample-repo");
    const text = runCli(["scan", sample, "--no-git", "--no-progress", "--no-color", "--quiet"]);
    expect(text.status).toBe(0);
    expect(text.stdout).toContain("GHOSTCHECK scan report");
    expect(text.stdout).toContain("Findings: 14 (2 critical, 11 warning, 1 notice, 0 information)");
    expect(text.stdout).toContain("[CRITICAL] Contradictory documented requirements (contradictory-requirement)");

    expect(runCli(["scan", sample, "--no-git", "--json", "--quiet", "--fail-on", "critical"]).status).toBe(2);
    expect(runCli(["scan", sample, "--no-git", "--json", "--quiet", "--fail-on", "notice"]).status).toBe(2);
    expect(runCli(["scan", sample, "--no-git", "--json", "--quiet", "--fail-on", "warning"]).status).toBe(2);

    const clean = copyFixture("clean-repo");
    const cleanRun = runCli(["scan", clean, "--no-git", "--json", "--quiet", "--fail-on", "critical"]);
    expect(cleanRun.status).toBe(0);
    const cleanReport = JSON.parse(cleanRun.stdout) as ScanReport;
    expect(cleanReport.findings).toEqual([]);
    expect(cleanReport.summary.findings).toBe(0);

    const badLevel = runCli(["scan", clean, "--fail-on", "apocalyptic"]);
    expect(badLevel.status).toBe(64);
    expect(badLevel.stderr).toContain("Invalid --fail-on value");

    const missing = runCli(["scan", join(tempDir("cli-missing"), "does-not-exist"), "--no-git"]);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("Error:");
  });

  it("applies repository config files, respects --no-repo-config, and reports config resolution", () => {
    const repo = copyFixture("sample-repo");
    writeFileSync(join(repo, ".ghostcheck.json"), JSON.stringify({ disabledRules: ["duplicate-instruction", "contradictory-requirement"], severityOverrides: { "missing-config": "CRITICAL" }, gitHistory: false }));

    const scan = runCli(["scan", repo, "--json", "--quiet"]);
    expect(scan.status, scan.stderr).toBe(0);
    const report = JSON.parse(scan.stdout) as ScanReport;
    expect(report.config.disabledRules).toEqual(["duplicate-instruction", "contradictory-requirement"]);
    expect(report.findings.some((f) => f.ruleId === "duplicate-instruction")).toBe(false);
    expect(report.findings.some((f) => f.ruleId === "contradictory-requirement")).toBe(false);
    expect(report.findings.filter((f) => f.ruleId === "missing-config").every((f) => f.severity === "CRITICAL")).toBe(true);
    expect(report.git.enabled).toBe(false);

    const ignored = runCli(["scan", repo, "--json", "--quiet", "--no-repo-config", "--no-git"]);
    expect(ignored.status, ignored.stderr).toBe(0);
    expect((JSON.parse(ignored.stdout) as ScanReport).findings.some((f) => f.ruleId === "duplicate-instruction")).toBe(true);

    const config = runCli(["config", repo, "--json"]);
    expect(config.status, config.stderr).toBe(0);
    const payload = JSON.parse(config.stdout) as { root: string; source: string; config: { disabledRules: string[]; gitHistory: boolean } };
    expect(payload.root).toBe(repo);
    expect(payload.source).toContain(".ghostcheck.json");
    expect(payload.config.disabledRules).toEqual(["duplicate-instruction", "contradictory-requirement"]);
    expect(payload.config.gitHistory).toBe(false);

    const explicitConfig = join(tempDir("cli-cfg"), "override.json");
    writeFileSync(explicitConfig, JSON.stringify({ gitHistory: false, maxFiles: 17 }));
    const overridden = runCli(["config", repo, "--config", explicitConfig, "--json"]);
    expect(overridden.status, overridden.stderr).toBe(0);
    const explicitPayload = JSON.parse(overridden.stdout) as { source: string; config: { maxFiles: number } };
    expect(explicitPayload.source).toBe(explicitConfig);
    expect(explicitPayload.config.maxFiles).toBe(17);
  });

  it("converts a saved report to SARIF on stdout or to a file", () => {
    const dir = tempDir("cli-sarif");
    const sample = copyFixture("sample-repo");
    const reportPath = join(dir, "sample.json");
    const scan = runCli(["scan", sample, "--json", "--quiet", "--no-git", "--out", reportPath]);
    expect(scan.status, scan.stderr).toBe(0);
    const report = JSON.parse(readFileSync(reportPath, "utf8")) as ScanReport;

    const stdoutRun = runCli(["sarif", reportPath]);
    expect(stdoutRun.status, stdoutRun.stderr).toBe(0);
    const log = JSON.parse(stdoutRun.stdout) as {
      version: string;
      runs: Array<{ tool: { driver: { name: string } }; results: Array<{ ruleId: string; partialFingerprints: Record<string, string> }> }>;
    };
    expect(log.version).toBe("2.1.0");
    expect(log.runs[0]?.tool.driver.name).toBe("GHOSTCHECK");
    expect(log.runs[0]?.results).toHaveLength(report.findings.length);
    expect(log.runs[0]?.results[0]?.partialFingerprints["ghostcheckFindingId/v1"]).toBe(report.findings[0]?.id);

    const sarifPath = join(dir, "results.sarif");
    const fileRun = runCli(["sarif", reportPath, "--out", sarifPath]);
    expect(fileRun.status, fileRun.stderr).toBe(0);
    expect(fileRun.stdout).toContain("SARIF report written to:");
    expect(JSON.parse(readFileSync(sarifPath, "utf8"))).toEqual(log);

    const missingArg = runCli(["sarif"]);
    expect(missingArg.status).toBe(64);
    expect(missingArg.stderr).toContain("Usage: ghostcheck sarif");
    const badReport = join(dir, "bad.json");
    writeFileSync(badReport, "{}");
    expect(runCli(["sarif", badReport]).status).toBe(1);
  });

  it("cleans up terminal scans from a SQLite database with dry-run support", () => {
    const dir = tempDir("cli-cleanup");
    const db = join(dir, "cleanup.db");
    const sample = copyFixture("sample-repo");
    const scan = runCli(["scan", sample, "--json", "--quiet", "--no-git", "--db", db]);
    expect(scan.status, scan.stderr).toBe(0);
    const report = JSON.parse(scan.stdout) as ScanReport;

    expect(runCli(["cleanup", "--json"]).status).toBe(64);
    expect(runCli(["cleanup", "--db", db, "--keep=-1"]).status).toBe(64);
    expect(runCli(["cleanup", "--db", db, "--keep", "1.5"]).status).toBe(64);
    const missingDb = runCli(["cleanup", "--db", join(dir, "missing.db"), "--keep", "10"]);
    expect(missingDb.status).toBe(1);
    expect(missingDb.stderr).toContain("does not exist");

    const preview = runCli(["cleanup", "--db", db, "--keep", "0", "--dry-run", "--json"]);
    expect(preview.status, preview.stderr).toBe(0);
    const previewPayload = JSON.parse(preview.stdout) as { dryRun: boolean; deletedCount: number; matchedCount: number; scans: Array<{ id: string }> };
    expect(previewPayload).toMatchObject({ dryRun: true, deletedCount: 0, matchedCount: 1 });
    expect(previewPayload.scans[0]?.id).toBe(report.scanId);

    const store = new GhostcheckStore(db);
    try {
      expect(store.getReport(report.scanId)).not.toBeNull();
    } finally {
      store.close();
    }

    const textPreview = runCli(["cleanup", "--db", db, "--keep", "0", "--dry-run"]);
    expect(textPreview.status).toBe(0);
    expect(textPreview.stdout).toContain("Would remove 1 scan(s)");

    const cleaned = runCli(["cleanup", "--db", db, "--keep", "0", "--json"]);
    expect(cleaned.status, cleaned.stderr).toBe(0);
    const cleanedPayload = JSON.parse(cleaned.stdout) as { dryRun: boolean; deletedCount: number; matchedCount: number };
    expect(cleanedPayload).toMatchObject({ dryRun: false, deletedCount: 1, matchedCount: 1 });

    const reopened = new GhostcheckStore(db);
    try {
      expect(reopened.getScan(report.scanId)).toBeNull();
      expect(reopened.getReport(report.scanId)).toBeNull();
      expect(reopened.listRepos().find((repo) => repo.name === basename(sample))?.scanCount).toBe(0);
    } finally {
      reopened.close();
    }
    const again = runCli(["cleanup", "--db", db, "--keep", "0", "--json"]);
    expect(again.status).toBe(0);
    expect(JSON.parse(again.stdout)).toMatchObject({ deletedCount: 0, matchedCount: 0 });
  });

  it("explains a finding by id in text and JSON, and rejects unknown ids", () => {
    const dir = tempDir("cli-explain");
    const out = join(dir, "sample.json");
    const sample = copyFixture("sample-repo");
    const scan = runCli(["scan", sample, "--json", "--quiet", "--no-git", "--out", out]);
    expect(scan.status, scan.stderr).toBe(0);
    const report = JSON.parse(scan.stdout) as ScanReport;
    const target = report.findings.find((f) => f.ruleId === "contradictory-requirement")!;

    const text = runCli(["explain", out, target.id]);
    expect(text.status, text.stderr).toBe(0);
    expect(text.stdout).toContain(`Finding ${target.id}`);
    expect(text.stdout).toContain("Rule: contradictory-requirement (contradiction)");
    expect(text.stdout).toContain("Documented text:");
    expect(text.stdout).toContain("Evidence:");
    expect(text.stdout).toContain("Rule description:");

    const json = runCli(["explain", out, target.id, "--json"]);
    expect(json.status, json.stderr).toBe(0);
    expect(JSON.parse(json.stdout)).toEqual(target);

    const missing = runCli(["explain", out, "gc-doesnotexist"]);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("was not found in report");
  });

  it("compares two saved reports as text and JSON", () => {
    const dir = tempDir("cli-compare");
    const sampleOut = join(dir, "sample.json");
    const cleanOut = join(dir, "clean.json");
    const sample = copyFixture("sample-repo");
    const clean = copyFixture("clean-repo");
    expect(runCli(["scan", sample, "--json", "--quiet", "--no-git", "--out", sampleOut]).status).toBe(0);
    expect(runCli(["scan", clean, "--json", "--quiet", "--no-git", "--out", cleanOut]).status).toBe(0);
    const sampleReport = JSON.parse(readFileSync(sampleOut, "utf8")) as ScanReport;
    const cleanReport = JSON.parse(readFileSync(cleanOut, "utf8")) as ScanReport;

    const json = runCli(["compare", sampleOut, cleanOut, "--json"]);
    expect(json.status, json.stderr).toBe(0);
    const comparison = JSON.parse(json.stdout) as {
      baseScanId: string;
      targetScanId: string;
      counts: { new: number; resolved: number; persisting: number };
      resolvedFindings: unknown[];
    };
    expect(comparison.baseScanId).toBe(sampleReport.scanId);
    expect(comparison.targetScanId).toBe(cleanReport.scanId);
    expect(comparison.counts).toEqual({ new: 0, resolved: 14, persisting: 0 });
    expect(comparison.resolvedFindings).toHaveLength(14);

    const text = runCli(["compare", sampleOut, cleanOut]);
    expect(text.status, text.stderr).toBe(0);
    expect(text.stdout).toContain("GHOSTCHECK scan comparison");
    expect(text.stdout).toContain("0 new, 14 resolved, 0 persisting findings");

    const reverse = JSON.parse(runCli(["compare", cleanOut, sampleOut, "--json"]).stdout) as { counts: { new: number; resolved: number; persisting: number } };
    expect(reverse.counts).toEqual({ new: 14, resolved: 0, persisting: 0 });

    const badReport = join(dir, "bad.json");
    writeFileSync(badReport, "{}");
    const bad = runCli(["compare", badReport, cleanOut]);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain("missing required GHOSTCHECK scan report fields");

    expect(runCli(["explain", sampleOut]).status).toBe(64);
    expect(runCli(["compare", sampleOut]).status).toBe(64);
    expect(existsSync(sampleOut)).toBe(true);
  });
});
