import { describe, expect, it } from "vitest";
import type { Finding, SuggestedCorrection } from "@ghostcheck/shared";
import { buildUnifiedPatch } from "@ghostcheck/core";

function finding(id: string, filePath: string, lineStart: number, lineEnd: number, correction: SuggestedCorrection, status: Finding["verificationStatus"] = "accepted"): Finding {
  return {
    id,
    ruleId: "package-manager-mismatch",
    family: "package-manager",
    title: "Test finding",
    severity: "WARNING",
    filePath,
    lineStart,
    lineEnd,
    originalText: "line",
    evidence: [],
    explanation: "test",
    confidence: { level: "high", basis: "test" },
    suggestedCorrection: correction,
    verificationStatus: status,
  };
}

function replace(lineStart: number, lineEnd: number, replacementText: string): SuggestedCorrection {
  return { available: true, operation: "replace-line", summary: "swap", replacementText, targetLineStart: lineStart, targetLineEnd: lineEnd };
}

const manualCorrection: SuggestedCorrection = { available: false, operation: "manual", summary: "manual edit" };

describe("buildUnifiedPatch", () => {
  it("builds a unified diff for an accepted replace-line correction with three lines of context", () => {
    const files = [{ path: "AGENTS.md", content: "# Title\n\nUse npm to install.\n\nKeep this.\n" }];
    const result = buildUnifiedPatch(files, [finding("f1", "AGENTS.md", 3, 3, replace(3, 3, "Use pnpm to install."))]);
    expect(result.filesChanged).toBe(1);
    expect(result.correctionsApplied).toBe(1);
    expect(result.skipped).toEqual([]);
    expect(result.patch).toBe(
      [
        "diff --git a/AGENTS.md b/AGENTS.md",
        "--- a/AGENTS.md",
        "+++ b/AGENTS.md",
        "@@ -1,5 +1,5 @@",
        " # Title",
        " ",
        "-Use npm to install.",
        "+Use pnpm to install.",
        " ",
        " Keep this.",
        "",
      ].join("\n"),
    );
    expect(result.resultingFiles["AGENTS.md"]).toBe("# Title\n\nUse pnpm to install.\n\nKeep this.\n");
  });

  it("merges nearby edits into one hunk and separates distant edits into multiple hunks", () => {
    const lines = Array.from({ length: 24 }, (_, index) => `line ${index + 1}`);
    const content = lines.join("\n") + "\n";
    const result = buildUnifiedPatch([{ path: "docs.md", content }], [
      finding("near", "docs.md", 3, 3, replace(3, 3, "LINE 3")),
      finding("near2", "docs.md", 6, 6, replace(6, 6, "LINE 6")),
      finding("far", "docs.md", 20, 20, replace(20, 20, "LINE 20")),
    ]);
    expect(result.correctionsApplied).toBe(3);
    expect(result.patch.match(/^@@ /gm)).toHaveLength(2);
    expect(result.patch).toContain("-line 3\n+LINE 3");
    expect(result.patch).toContain("-line 6\n+LINE 6");
    expect(result.patch).toContain("-line 20\n+LINE 20");
    expect(result.resultingFiles["docs.md"]).toContain("LINE 20\nline 21\n");
  });

  it("supports multi-line replacement and delete-line operations", () => {
    const content = "a\nb\nc\nd\n";
    const multi = buildUnifiedPatch([{ path: "x.md", content }], [
      finding("m", "x.md", 2, 3, replace(2, 3, "B1\nB2\nB3")),
    ]);
    expect(multi.resultingFiles["x.md"]).toBe("a\nB1\nB2\nB3\nd\n");
    const del = buildUnifiedPatch([{ path: "x.md", content }], [
      finding("d", "x.md", 1, 1, { available: true, operation: "delete-line", summary: "drop", targetLineStart: 1, targetLineEnd: 1 }),
    ]);
    expect(del.resultingFiles["x.md"]).toBe("b\nc\nd\n");
  });

  it("skips manual, unaccepted, duplicate, overlapping, out-of-range and no-op corrections with reasons", () => {
    const files = [{ path: "AGENTS.md", content: "one\ntwo\nthree\n" }];
    const result = buildUnifiedPatch(files, [
      finding("ok", "AGENTS.md", 2, 2, replace(2, 2, "TWO")),
      finding("manual", "AGENTS.md", 1, 1, manualCorrection),
      finding("rejected", "AGENTS.md", 1, 1, replace(1, 1, "ONE"), "rejected"),
      finding("unverified", "AGENTS.md", 1, 1, replace(1, 1, "ONE"), "unverified"),
      finding("ok-dup", "AGENTS.md", 2, 2, replace(2, 2, "TWO")),
      finding("overlap", "AGENTS.md", 2, 3, replace(2, 3, "X\nY")),
      finding("range", "AGENTS.md", 9, 9, replace(9, 9, "NINE")),
      finding("noop", "AGENTS.md", 3, 3, replace(3, 3, "three")),
    ]);
    expect(result.filesChanged).toBe(1);
    expect(result.correctionsApplied).toBe(1);
    expect(result.resultingFiles["AGENTS.md"]).toBe("one\nTWO\nthree\n");
    const reasons = Object.fromEntries(result.skipped.map((item) => [item.findingId, item.reason]));
    expect(reasons.manual).toMatch(/manual/i);
    expect(reasons.rejected).toMatch(/not marked accepted/);
    expect(reasons.unverified).toMatch(/not marked accepted/);
    expect(reasons["ok-dup"]).toMatch(/Overlaps another accepted correction/);
    expect(reasons.overlap).toMatch(/Overlaps another accepted correction/);
    expect(reasons.range).toMatch(/outside the stored file snapshot/);
    expect(reasons.noop).toMatch(/no textual change/);
  });

  it("skips findings whose file snapshot is unavailable and handles missing final newline", () => {
    const missing = buildUnifiedPatch([{ path: "AGENTS.md", content: "a\n" }], [finding("gone", "CLAUDE.md", 1, 1, replace(1, 1, "b"))]);
    expect(missing.filesChanged).toBe(0);
    expect(missing.patch).toBe("");
    expect(missing.skipped[0]?.reason).toMatch(/snapshot is unavailable/);

    const noNewline = buildUnifiedPatch([{ path: "README.md", content: "first\nlast line" }], [finding("last", "README.md", 2, 2, replace(2, 2, "new last line"))]);
    expect(noNewline.patch).toContain("-last line");
    expect(noNewline.patch).toContain("+new last line");
    expect(noNewline.patch).toContain("\\ No newline at end of file");
    expect(noNewline.resultingFiles["README.md"]).toBe("first\nnew last line");
  });
});
