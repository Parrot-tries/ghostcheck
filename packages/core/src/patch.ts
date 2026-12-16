import type { Finding, SuggestedCorrection } from "@ghostcheck/shared";
import { normalizeNewlines } from "./util.js";

export interface PatchFileInput {
  path: string;
  content: string;
}

export interface PatchBuildResult {
  patch: string;
  filesChanged: number;
  correctionsApplied: number;
  skipped: Array<{ findingId: string; reason: string }>;
  resultingFiles: Record<string, string>;
}

interface Edit {
  findingId: string;
  oldStart: number;
  oldEnd: number;
  newLines: string[];
}

interface Hunk {
  start: number;
  end: number;
  edits: Edit[];
}

const CONTEXT_LINES = 3;

function splitForEdit(content: string): { lines: string[]; hasFinalNewline: boolean } {
  const normalized = normalizeNewlines(content);
  if (normalized === "") return { lines: [], hasFinalNewline: false };
  if (normalized.endsWith("\n")) {
    return { lines: normalized.slice(0, -1).split("\n"), hasFinalNewline: true };
  }
  return { lines: normalized.split("\n"), hasFinalNewline: false };
}

function replacementLines(correction: SuggestedCorrection): string[] {
  if (correction.operation === "delete-line") return [];
  const normalized = normalizeNewlines(correction.replacementText ?? "");
  if (normalized === "") return [];
  const withoutTrailingNewline = normalized.endsWith("\n") ? normalized.slice(0, -1) : normalized;
  return withoutTrailingNewline.split("\n");
}

function applyEdits(oldLines: string[], edits: Edit[]): string[] {
  const result: string[] = [];
  let cursor = 1;
  for (const edit of edits) {
    while (cursor < edit.oldStart) {
      result.push(oldLines[cursor - 1] ?? "");
      cursor += 1;
    }
    result.push(...edit.newLines);
    cursor = edit.oldEnd + 1;
  }
  while (cursor <= oldLines.length) {
    result.push(oldLines[cursor - 1] ?? "");
    cursor += 1;
  }
  return result;
}

function generateFileDiff(
  path: string,
  oldLines: string[],
  oldFinalNewline: boolean,
  edits: Edit[],
): { diff: string; newLines: string[] } {
  const hunks: Hunk[] = [];
  for (const edit of edits) {
    const start = Math.max(1, edit.oldStart - CONTEXT_LINES);
    const end = Math.min(oldLines.length, edit.oldEnd + CONTEXT_LINES);
    const last = hunks[hunks.length - 1];
    if (last && start <= last.end + 1) {
      last.end = Math.max(last.end, end);
      last.edits.push(edit);
    } else {
      hunks.push({ start, end, edits: [edit] });
    }
  }

  const newLines = applyEdits(oldLines, edits);
  const newFinalNewline = oldFinalNewline && newLines.length > 0;
  const noNewlineMarker = "\\ No newline at end of file";

  let diff = `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n`;
  let deltaBefore = 0;

  for (const hunk of hunks) {
    const editByStart = new Map<number, Edit>();
    for (const edit of hunk.edits) editByStart.set(edit.oldStart, edit);
    const body: string[] = [];
    let newCount = 0;
    let line = hunk.start;
    while (line <= hunk.end) {
      const edit = editByStart.get(line);
      if (edit) {
        for (let removed = edit.oldStart; removed <= edit.oldEnd; removed += 1) {
          body.push("-" + (oldLines[removed - 1] ?? ""));
          if (removed === oldLines.length && !oldFinalNewline) body.push(noNewlineMarker);
        }
        for (let added = 0; added < edit.newLines.length; added += 1) {
          body.push("+" + (edit.newLines[added] ?? ""));
          if (
            added === edit.newLines.length - 1 &&
            edit.oldEnd === oldLines.length &&
            !newFinalNewline
          ) {
            body.push(noNewlineMarker);
          }
        }
        newCount += edit.newLines.length;
        line = edit.oldEnd + 1;
        continue;
      }
      const oldLine = oldLines[line - 1] ?? "";
      body.push(" " + oldLine);
      if (line === oldLines.length && !oldFinalNewline) body.push(noNewlineMarker);
      newCount += 1;
      line += 1;
    }
    const oldCount = hunk.end - hunk.start + 1;
    let newStart = hunk.start + deltaBefore;
    if (newCount === 0) newStart -= 1;
    if (newStart < 0) newStart = 0;
    diff += `@@ -${hunk.start},${oldCount} +${newStart},${newCount} @@\n`;
    diff += body.join("\n") + "\n";
    deltaBefore += hunk.edits.reduce(
      (sum, edit) => sum + edit.newLines.length - (edit.oldEnd - edit.oldStart + 1),
      0,
    );
  }

  return { diff, newLines };
}

/**
 * Build a unified patch from accepted findings without touching the filesystem.
 * Overlapping edits and edits against unavailable file snapshots are skipped
 * and reported individually rather than guessed at.
 */
export function buildUnifiedPatch(files: PatchFileInput[], acceptedFindings: Finding[]): PatchBuildResult {
  const skipped: Array<{ findingId: string; reason: string }> = [];
  const fileByPath = new Map<string, string>(files.map((file) => [file.path, normalizeNewlines(file.content)]));
  const grouped = new Map<string, Finding[]>();
  const seenFindingIds = new Set<string>();
  for (const finding of acceptedFindings) {
    if (finding.verificationStatus !== "accepted") {
      skipped.push({ findingId: finding.id, reason: "Finding is not marked accepted." });
      continue;
    }
    if (seenFindingIds.has(finding.id)) continue;
    seenFindingIds.add(finding.id);
    const list = grouped.get(finding.filePath) ?? [];
    list.push(finding);
    grouped.set(finding.filePath, list);
  }

  const diffs: string[] = [];
  const resultingFiles: Record<string, string> = {};
  let filesChanged = 0;
  let correctionsApplied = 0;

  for (const [filePath, findings] of grouped) {
    const original = fileByPath.get(filePath);
    if (original === undefined) {
      for (const finding of findings) {
        skipped.push({ findingId: finding.id, reason: "Original file snapshot is unavailable for this finding." });
      }
      continue;
    }
    const { lines: oldLines, hasFinalNewline } = splitForEdit(original);
    const candidates: Edit[] = [];
    for (const finding of findings) {
      const correction = finding.suggestedCorrection;
      if (!correction.available || correction.operation === "manual") {
        skipped.push({ findingId: finding.id, reason: "Correction is a manual instruction; no automatic patch is generated." });
        continue;
      }
      const oldStart = correction.targetLineStart ?? finding.lineStart;
      const oldEnd = correction.targetLineEnd ?? finding.lineEnd;
      if (!Number.isInteger(oldStart) || !Number.isInteger(oldEnd) || oldStart < 1 || oldEnd < oldStart || oldEnd > oldLines.length) {
        skipped.push({ findingId: finding.id, reason: "Correction line range lies outside the stored file snapshot." });
        continue;
      }
      const newLines = replacementLines(correction);
      const oldChunk = oldLines.slice(oldStart - 1, oldEnd);
      if (oldChunk.length === newLines.length && oldChunk.every((value, index) => value === newLines[index])) {
        skipped.push({ findingId: finding.id, reason: "Suggested edit produces no textual change." });
        continue;
      }
      candidates.push({ findingId: finding.id, oldStart, oldEnd, newLines });
    }
    candidates.sort((a, b) => a.oldStart - b.oldStart || a.oldEnd - b.oldEnd);
    const accepted: Edit[] = [];
    for (const candidate of candidates) {
      const previous = accepted[accepted.length - 1];
      if (previous && candidate.oldStart <= previous.oldEnd) {
        skipped.push({
          findingId: candidate.findingId,
          reason: `Overlaps another accepted correction at line ${previous.oldStart}; resolve manually.`,
        });
        continue;
      }
      accepted.push(candidate);
    }
    if (accepted.length === 0) continue;
    const { diff, newLines } = generateFileDiff(filePath, oldLines, hasFinalNewline, accepted);
    const newFinalNewline = hasFinalNewline && newLines.length > 0;
    const newContent = newLines.length === 0 ? "" : newLines.join("\n") + (newFinalNewline ? "\n" : "");
    if (newContent === original) {
      for (const edit of accepted) {
        skipped.push({ findingId: edit.findingId, reason: "Combined edits produce no textual change." });
      }
      continue;
    }
    diffs.push(diff);
    resultingFiles[filePath] = newContent;
    filesChanged += 1;
    correctionsApplied += accepted.length;
  }

  return { patch: diffs.join(""), filesChanged, correctionsApplied, skipped, resultingFiles };
}
