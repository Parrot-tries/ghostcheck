import { afterEach, describe, expect, it } from "vitest";
import { runScan, sarifArtifactUri, toSarif } from "@ghostcheck/analyzer";
import type { Finding } from "@ghostcheck/shared";
import { copyFixture, makeTempDir, removeDir } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) removeDir(dirs.pop()!);
});

async function scanFixture(name: string) {
  const dir = copyFixture(name);
  dirs.push(dir);
  return runScan({
    sourcePath: dir,
    sourceType: "local",
    useRepoConfigFile: false,
    configPatch: { gitHistory: false },
  });
}

function finding(overrides: Partial<Finding>): Finding {
  return {
    id: "gc-0123456789ab",
    ruleId: "package-manager-mismatch",
    family: "package-manager",
    title: "Package-manager requirement conflicts with repository evidence",
    severity: "WARNING",
    filePath: "AGENTS.md",
    lineStart: 3,
    lineEnd: 3,
    originalText: "Use npm to install dependencies.",
    evidence: [],
    explanation: "The lockfile is pnpm-lock.yaml.",
    confidence: { level: "high", basis: "Lockfile and manifest agree." },
    suggestedCorrection: {
      available: true,
      operation: "replace-line",
      summary: "Replace npm with pnpm.",
      replacementText: "Use pnpm to install dependencies.",
      targetLineStart: 3,
      targetLineEnd: 3,
    },
    verificationStatus: "unverified",
    ...overrides,
  };
}

describe("SARIF export", () => {
  it("converts a real scan report into a SARIF 2.1.0 log with rules, locations, fingerprints and fixes", async () => {
    const { report } = await scanFixture("sample-repo");
    const sarif = toSarif(report);
    expect(sarif.$schema).toBe("https://json.schemastore.org/sarif-2.1.0.json");
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.runs).toHaveLength(1);
    const run = sarif.runs[0]!;
    expect(run.tool.driver).toMatchObject({
      name: "GHOSTCHECK",
      version: report.toolVersion,
      semanticVersion: report.toolVersion,
    });
    expect(run.tool.driver.rules.length).toBeGreaterThan(0);
    expect(new Set(run.tool.driver.rules.map((rule) => rule.id))).toEqual(new Set(report.findings.map((f) => f.ruleId)));
    expect(run.results).toHaveLength(report.findings.length);
    expect(run.invocations[0]).toMatchObject({ executionSuccessful: true, endTimeUtc: report.generatedAt });

    for (const [index, finding] of report.findings.entries()) {
      const result = run.results[index]!;
      expect(result.ruleId).toBe(finding.ruleId);
      expect(result.ruleIndex).toBe(run.tool.driver.rules.findIndex((rule) => rule.id === finding.ruleId));
      expect(result.partialFingerprints["ghostcheckFindingId/v1"]).toBe(finding.id);
      expect(result.locations[0]?.physicalLocation.artifactLocation.uri).toBe(sarifArtifactUri(finding.filePath));
      expect(result.locations[0]?.physicalLocation.region).toMatchObject({
        startLine: finding.lineStart,
        endLine: finding.lineEnd,
        snippet: { text: finding.originalText },
      });
      expect(result.message.text).toContain(finding.title);
      expect(result.message.text).toContain(finding.explanation);
      expect(result.message.text).toContain(finding.suggestedCorrection.summary);
      expect(result.properties).toMatchObject({
        severity: finding.severity,
        confidenceLevel: finding.confidence.level,
        verificationStatus: "unverified",
      });
      const auto = finding.suggestedCorrection.available && finding.suggestedCorrection.operation === "replace-line";
      expect(Boolean(result.fixes)).toBe(auto);
      if (auto && result.fixes) {
        const replacement = result.fixes[0]!.artifactChanges[0]!.replacements[0]!;
        expect(replacement.deletedRegion).toEqual({ startLine: finding.lineStart, endLine: finding.lineEnd });
        expect(replacement.insertedContent?.text).toBe(finding.suggestedCorrection.replacementText);
      }
    }

    const critical = run.results.find((result) => result.properties.severity === "CRITICAL");
    expect(critical?.level).toBe("error");
    expect(run.results.find((result) => result.properties.severity === "WARNING")?.level).toBe("warning");
    expect(run.results.find((result) => result.properties.severity === "NOTICE")?.level).toBe("note");
  });

  it("encodes artifact paths and ignores unreferenced catalog rules in clean scans", async () => {
    expect(sarifArtifactUri("docs/a b#c?.md")).toBe("docs/a%20b%23c%3F.md");
    expect(sarifArtifactUri("packages\\core\\src\\file name.ts")).toBe("packages/core/src/file%20name.ts");
    expect(sarifArtifactUri("./README.md")).toBe("README.md");

    const { report } = await scanFixture("clean-repo");
    const sarif = toSarif(report);
    expect(sarif.runs[0]!.tool.driver.rules).toEqual([]);
    expect(sarif.runs[0]!.results).toEqual([]);
    expect(sarif.runs[0]!.properties.ghostcheck).toMatchObject({
      scanId: report.scanId,
      repoName: report.repoName,
      schemaVersion: report.schemaVersion,
    });
  });

  it("emits limit warnings as tool notifications and handles delete-line and manual corrections", async () => {
    const { report } = await scanFixture("sample-repo");
    const deletion = finding({
      id: "gc-delete000001",
      ruleId: "path-missing",
      family: "path",
      severity: "WARNING",
      lineStart: 4,
      lineEnd: 5,
      suggestedCorrection: {
        available: true,
        operation: "delete-line",
        summary: "Delete the stale path instruction.",
        targetLineStart: 4,
        targetLineEnd: 5,
      },
    });
    const manual = finding({
      id: "gc-manual000002",
      ruleId: "environment-mismatch",
      family: "environment",
      severity: "INFORMATION",
      confidence: { level: "low", basis: "Single version reference." },
      suggestedCorrection: { available: false, operation: "manual", summary: "Confirm the runtime version manually." },
    });
    const synthetic = {
      ...report,
      limits: { ...report.limits, warnings: ["Repository exceeded the file-count limit."] },
      findings: [deletion, manual],
    };
    const sarif = toSarif(synthetic);
    const run = sarif.runs[0]!;
    expect(run.invocations[0]!.toolExecutionNotifications).toEqual([
      { level: "warning", message: { text: "Repository exceeded the file-count limit." } },
    ]);
    expect(run.tool.driver.rules.map((rule) => rule.id)).toEqual(["path-missing", "environment-mismatch"]);
    const [deleteResult, manualResult] = run.results;
    expect(deleteResult!.fixes?.[0]?.artifactChanges[0]?.replacements[0]).toEqual({
      deletedRegion: { startLine: 4, endLine: 5 },
      insertedContent: { text: "" },
    });
    expect(deleteResult!.fixes?.[0]?.description.text).toContain("Delete the stale path instruction.");
    expect(manualResult!.level).toBe("none");
    expect(manualResult!.fixes).toBeUndefined();
    expect(manualResult!.properties).toMatchObject({ confidenceLevel: "low", severity: "INFORMATION" });
  });
});
