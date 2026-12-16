import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import type { ScanReport } from "@ghostcheck/shared";
import { SCHEMA_VERSION } from "@ghostcheck/shared";
import { buildUnifiedPatch, ScanCancelledError } from "@ghostcheck/core";
import { compareReports, runScan } from "@ghostcheck/analyzer";
import { commitAll, copyFixture, initGitRepo, makeTempDir, removeDir, writeFiles } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) removeDir(dirs.pop()!);
});

function tempDir(prefix: string): string {
  const dir = makeTempDir(prefix);
  dirs.push(dir);
  return dir;
}

async function scanFixture(name: string, patch: Record<string, unknown> = { gitHistory: false }, useRepoConfigFile = false): Promise<ScanReport> {
  const { report } = await runScan({
    sourcePath: copyFixture(name),
    sourceType: "local",
    useRepoConfigFile,
    configPatch: patch,
  });
  return report;
}

describe("runScan on repository fixtures", () => {
  it("reports evidence-backed findings for the inconsistent sample repository", async () => {
    const report = await scanFixture("sample-repo");
    const rulesSeen = new Set(report.findings.map((f) => f.ruleId));
    for (const expected of [
      "contradictory-requirement",
      "package-manager-mismatch",
      "command-tooling-mismatch",
      "missing-config",
      "environment-mismatch",
      "framework-mismatch",
      "duplicate-instruction",
    ]) {
      expect(rulesSeen, `expected rule ${expected}`).toContain(expected);
    }
    expect(report.schemaVersion).toBe(SCHEMA_VERSION);
    expect(report.semantic).toMatchObject({ enabled: false, status: "not_run" });
    expect(report.summary.filesScanned).toBe(8);
    expect(report.summary.instructionFiles).toBe(3);
    expect(report.summary.findings).toBe(report.findings.length);
    expect(report.summary.findings).toBe(14);
    expect(report.summary.findingsBySeverity.CRITICAL).toBe(2);
    expect(report.summary.findingsBySeverity.WARNING).toBe(report.findings.filter((f) => f.severity === "WARNING").length);
    expect(report.git).toMatchObject({ enabled: false });
    expect(report.steps.map((step) => step.name)).toContain("Git history inspection");
    expect(report.steps.at(-1)?.name).toBe("Scan total");
    expect(report.facts.packageManagers[0]?.name).toBe("pnpm");
    expect(report.facts.lockfiles).toContain("pnpm-lock.yaml");
    expect(report.facts.frameworks.map((f) => f.name)).toEqual(expect.arrayContaining(["nextjs", "react", "typescript"]));

    const snapshotByFile = new Map(report.instructionFiles.map((file) => [file.path, file]));
    for (const finding of report.findings) {
      expect(finding.id).toMatch(/^gc-[0-9a-f]{12}$/);
      expect(finding.evidence.length).toBeGreaterThanOrEqual(2);
      expect(finding.explanation.length).toBeGreaterThan(20);
      expect(["high", "medium", "low"]).toContain(finding.confidence.level);
      expect(finding.confidence.basis.length).toBeGreaterThan(5);
      expect(finding.verificationStatus).toBe("unverified");
      expect(finding.lineStart).toBeGreaterThanOrEqual(1);
      expect(finding.lineEnd).toBeGreaterThanOrEqual(finding.lineStart);
      expect(snapshotByFile.has(finding.filePath)).toBe(true);
      expect(finding.suggestedCorrection.summary.length).toBeGreaterThan(5);
    }
  });

  it("produces a precise, auto-correctable package-manager finding that applies as a patch", async () => {
    const { report, snapshots } = await runScan({
      sourcePath: copyFixture("sample-repo"),
      sourceType: "local",
      useRepoConfigFile: false,
      configPatch: { gitHistory: false },
    });
    const pmFindings = report.findings.filter((f) => f.ruleId === "package-manager-mismatch");
    expect(pmFindings.length).toBe(6);
    const req = pmFindings.find((f) => f.filePath === "AGENTS.md" && f.lineStart === 3);
    expect(req).toBeDefined();
    expect(req?.originalText).toBe("Use npm to install dependencies and run scripts.");
    expect(req?.suggestedCorrection).toMatchObject({
      available: true,
      operation: "replace-line",
      replacementText: "Use pnpm to install dependencies and run scripts.",
      targetLineStart: 3,
      targetLineEnd: 3,
    });
    const evidenceText = req!.evidence.map((e) => `${e.kind}:${e.filePath ?? ""}:${e.summary}`).join("\n");
    expect(evidenceText).toContain("package.json");
    expect(evidenceText).toContain("pnpm-lock.yaml");
    expect(req?.explanation).toContain("pnpm@9.15.0");

    const nodeFinding = report.findings.find((f) => f.ruleId === "environment-mismatch");
    expect(nodeFinding?.explanation).toContain('node version of "22"');
    expect(nodeFinding?.explanation).not.toContain("2222");
    expect(nodeFinding?.suggestedCorrection.operation).toBe("manual");

    const dup = report.findings.find((f) => f.ruleId === "duplicate-instruction");
    expect(dup?.explanation).toContain("3 times");
    expect(dup?.originalText).toBe("Run `npm run build` before submitting a pull request.");

    // Accept every finding; only automatic corrections should land in the patch.
    const accepted = report.findings.map((f) => ({ ...f, verificationStatus: "accepted" as const }));
    const patchResult = buildUnifiedPatch(
      Object.entries(snapshots).map(([path, content]) => ({ path, content })),
      accepted,
    );
    expect(patchResult.correctionsApplied).toBe(6);
    expect(patchResult.filesChanged).toBe(3);
    expect(patchResult.skipped.length).toBe(report.findings.length - 6);
    expect(patchResult.skipped.every((item) => /manual/i.test(item.reason))).toBe(true);
    expect(patchResult.resultingFiles["AGENTS.md"]).toContain("Use pnpm to install dependencies and run scripts.");
    expect(patchResult.resultingFiles["CLAUDE.md"]).toContain("Run `pnpm run build` before submitting a pull request.");
    expect(patchResult.resultingFiles["README.md"]).toContain("Run `pnpm run build` before submitting a pull request.");

    const applyDir = tempDir("apply");
    writeFiles(applyDir, {
      "AGENTS.md": snapshots["AGENTS.md"]!,
      "CLAUDE.md": snapshots["CLAUDE.md"]!,
      "README.md": snapshots["README.md"]!,
    });
    const patchFile = join(applyDir, "fix.patch");
    writeFileSync(patchFile, patchResult.patch, "utf8");
    const check = spawnSync("git", ["apply", "--check", patchFile], { cwd: applyDir, encoding: "utf8" });
    expect(check.status, check.stderr).toBe(0);
  });

  it("reports zero findings for the consistent clean repository", async () => {
    const report = await scanFixture("clean-repo");
    expect(report.findings).toEqual([]);
    expect(report.summary.findings).toBe(0);
    expect(report.summary.filesScanned).toBe(4);
    expect(report.instructions.map((i) => i.value)).toEqual(expect.arrayContaining(["npm", "npm run build", "npm test", "src/", "Express"]));
    expect(report.graph.nodes.length).toBeGreaterThan(0);
    expect(report.graph.edges.length).toBeGreaterThan(0);
  });

  it("honors disabled rules, severity overrides and repository config files", async () => {
    const report = await scanFixture("sample-repo", {
      gitHistory: false,
      disabledRules: ["duplicate-instruction", "contradictory-requirement"],
      severityOverrides: { "missing-config": "CRITICAL" },
    });
    expect(report.findings.some((f) => f.ruleId === "duplicate-instruction")).toBe(false);
    expect(report.findings.some((f) => f.ruleId === "contradictory-requirement")).toBe(false);
    const missingConfig = report.findings.filter((f) => f.ruleId === "missing-config");
    expect(missingConfig.length).toBe(2);
    expect(missingConfig.every((f) => f.severity === "CRITICAL")).toBe(true);
    expect(report.config.disabledRules).toEqual(["duplicate-instruction", "contradictory-requirement"]);

    const dir = copyFixture("sample-repo");
    writeFileSync(join(dir, ".ghostcheck.json"), JSON.stringify({ disabledRules: ["duplicate-instruction"], gitHistory: false }));
    const withRepoConfig = await runScan({ sourcePath: dir, sourceType: "local" });
    expect(withRepoConfig.report.findings.some((f) => f.ruleId === "duplicate-instruction")).toBe(false);
    expect(withRepoConfig.report.config.gitHistory).toBe(false);
    const ignoredRepoConfig = await runScan({ sourcePath: dir, sourceType: "local", useRepoConfigFile: false, configPatch: { gitHistory: false } });
    expect(ignoredRepoConfig.report.findings.some((f) => f.ruleId === "duplicate-instruction")).toBe(true);
  });

  it("enforces the maxFiles limit and records warnings", async () => {
    const dir = copyFixture("sample-repo");
    writeFiles(dir, { "docs/a.md": "# A\n", "docs/b.md": "# B\n", "docs/c.md": "# C\n", "docs/d.md": "# D\n" });
    const { report } = await runScan({ sourcePath: dir, sourceType: "local", useRepoConfigFile: false, configPatch: { gitHistory: false, maxFiles: 3 } });
    expect(report.summary.filesScanned).toBeLessThanOrEqual(3);
    expect(report.limits.maxFiles).toBe(3);
    expect(report.limits.warnings.some((warning) => /maxFiles/.test(warning))).toBe(true);
  });

  it("supports cancellation through pipeline hooks without touching the repository", async () => {
    const dir = copyFixture("sample-repo");
    await expect(
      runScan({ sourcePath: dir, sourceType: "local", useRepoConfigFile: false, configPatch: { gitHistory: false }, shouldCancel: () => true }),
    ).rejects.toBeInstanceOf(ScanCancelledError);
    expect(existsSync(join(dir, "AGENTS.md"))).toBe(true);
  });
});

describe("Git history analysis", () => {
  it("detects renamed and deleted components, proposes a rename correction, and flags stale docs", async () => {
    const dir = tempDir("git-repo");
    initGitRepo(dir);
    const manifest = {
      name: "git-demo",
      version: "1.0.0",
      packageManager: "npm@10.9.0",
      scripts: { build: "node build.js" },
      dependencies: {},
    };
    writeFiles(dir, {
      "AGENTS.md": "# Agents\n\nUse npm for scripts.\n\nEntry point: `src/old-name.ts`.\nDeploy with `scripts/deploy.sh`.\n",
      "package.json": JSON.stringify(manifest, null, 2) + "\n",
      "package-lock.json": JSON.stringify({ name: "git-demo", lockfileVersion: 3, packages: {} }, null, 2) + "\n",
      "src/old-name.ts": "export const value = 1;\n",
      "scripts/deploy.sh": "echo deploy\n",
    });
    commitAll(dir, "initial commit", "2026-01-01T10:00:00Z");

    mkdirSync(join(dir, "src"), { recursive: true });
    const move = spawnSync("git", ["-C", dir, "mv", "src/old-name.ts", "src/new-name.ts"], { encoding: "utf8" });
    expect(move.status, move.stderr).toBe(0);
    unlinkSync(join(dir, "scripts", "deploy.sh"));
    writeFiles(dir, { "package.json": JSON.stringify({ ...manifest, scripts: { build: "node build.js", test: "node --test" } }, null, 2) + "\n" });
    commitAll(dir, "refactor: rename entry module and drop old deploy script", "2026-02-01T10:00:00Z");

    const { report } = await runScan({ sourcePath: dir, sourceType: "local", useRepoConfigFile: false });
    expect(report.git.enabled).toBe(true);
    expect(report.git.commitsInspected).toBeGreaterThanOrEqual(2);
    expect(report.git.renamedPathCount).toBeGreaterThanOrEqual(1);
    expect(report.git.deletedPathCount).toBeGreaterThanOrEqual(2);

    const removed = report.findings.filter((f) => f.ruleId === "removed-component");
    const renamed = removed.find((f) => f.lineStart === 5);
    expect(renamed).toBeDefined();
    expect(renamed?.confidence.level).toBe("high");
    expect(renamed?.evidence.some((e) => e.kind === "git-history" && /renamed to 'src\/new-name\.ts'/.test(e.summary))).toBe(true);
    expect(renamed?.suggestedCorrection).toMatchObject({
      available: true,
      operation: "replace-line",
      replacementText: "Entry point: `src/new-name.ts`.",
      targetLineStart: 5,
      targetLineEnd: 5,
    });
    const deleted = removed.find((f) => f.lineStart === 6);
    expect(deleted?.evidence.some((e) => e.kind === "git-history" && /was deleted in commit/.test(e.summary))).toBe(true);
    expect(deleted?.suggestedCorrection.operation).toBe("manual");
    expect(report.findings.some((f) => f.ruleId === "path-missing" && f.lineStart === 5)).toBe(false);

    const outdated = report.findings.find((f) => f.ruleId === "outdated-documentation");
    expect(outdated).toBeDefined();
    expect(outdated?.filePath).toBe("AGENTS.md");
    expect(outdated?.evidence.some((e) => e.kind === "git-history" && /package\.json/.test(e.summary))).toBe(true);
    expect(readFileSync(join(dir, "src", "new-name.ts"), "utf8")).toContain("value = 1");
  });

  it("never inspects Git for extracted archives", async () => {
    const dir = copyFixture("sample-repo");
    initGitRepo(dir);
    commitAll(dir, "init", "2026-01-01T10:00:00Z");
    const { report } = await runScan({ sourcePath: dir, sourceType: "zip", useRepoConfigFile: false, configPatch: { gitHistory: true } });
    expect(report.git.enabled).toBe(false);
    expect(report.git.reason).toMatch(/ZIP/);
  });
});

describe("compareReports", () => {
  it("classifies new, resolved and persisting findings by stable ID across edits", async () => {
    const dir = copyFixture("sample-repo");
    const base = (await runScan({ sourcePath: dir, sourceType: "local", scanId: "scan-base", useRepoConfigFile: false, configPatch: { gitHistory: false } })).report;

    // Fix the npm prose requirement and the Vue reference, shift line numbers
    // with two leading blank lines, and introduce a new missing path.
    const agentsPath = join(dir, "AGENTS.md");
    const original = readFileSync(agentsPath, "utf8");
    const edited =
      "\n\n" +
      original
        .replace("Use npm to install dependencies and run scripts.", "Use pnpm to install dependencies and run scripts.")
        .replace("The project uses Vue for the admin interface.", "The project serves a health endpoint documented in `ops/health.md`.");
    writeFileSync(agentsPath, edited, "utf8");
    const target = (await runScan({ sourcePath: dir, sourceType: "local", scanId: "scan-target", useRepoConfigFile: false, configPatch: { gitHistory: false } })).report;

    const comparison = compareReports(base, target);
    expect(comparison.baseScanId).toBe("scan-base");
    expect(comparison.targetScanId).toBe("scan-target");
    expect(comparison.counts.new + comparison.counts.persisting).toBe(target.findings.length);
    expect(comparison.counts.resolved + comparison.counts.persisting).toBe(base.findings.length);
    expect(comparison.counts.resolved).toBeGreaterThanOrEqual(2);
    expect(comparison.counts.persisting).toBeGreaterThan(0);
    expect(comparison.newFindings.some((f) => f.ruleId === "path-missing" && f.originalText.includes("ops/health.md"))).toBe(true);
    expect(comparison.resolvedFindings.some((f) => f.ruleId === "package-manager-mismatch" && f.filePath === "AGENTS.md" && f.lineStart === 3)).toBe(true);
    expect(comparison.resolvedFindings.some((f) => f.ruleId === "framework-mismatch")).toBe(true);

    // The persisting indentation contradiction shifted lines but kept its stable ID.
    const baseContra = base.findings.find((f) => f.ruleId === "contradictory-requirement" && f.originalText.includes("tabs"))!;
    const targetContra = target.findings.find((f) => f.id === baseContra.id);
    expect(targetContra).toBeDefined();
    expect(targetContra!.lineStart).toBe(baseContra.lineStart + 2);
    expect(comparison.persistingFindings.some((f) => f.id === baseContra.id)).toBe(true);
    expect(comparison.summary).toContain(`${comparison.counts.new} new, ${comparison.counts.resolved} resolved, ${comparison.counts.persisting} persisting`);
  });
});
