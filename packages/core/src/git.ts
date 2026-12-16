import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { GitSummary } from "@ghostcheck/shared";
import { errorMessage, toPosix } from "./util.js";

const execFileAsync = promisify(execFile);

export interface GitChange {
  commit: string;
  timestamp: number;
  subject: string;
  status: string;
  path: string;
  oldPath?: string;
}

export interface GitRename {
  from: string;
  to: string;
  commit: string;
  timestamp: number;
}

export interface GitHistory {
  enabled: boolean;
  reason?: string;
  headCommit?: string;
  headTimestamp?: number;
  headSubject?: string;
  commitsInspected: number;
  changes: GitChange[];
  deletedPaths: string[];
  renamedPaths: GitRename[];
  lastCommitByPath: Record<string, { commit: string; timestamp: number }>;
}

const GIT_FIELDS = "\x1f";
const COMMIT_PREFIX = "@@@";
const MAX_LOG_BYTES = 8 * 1024 * 1024;

async function runGit(rootDir: string, args: string[], timeoutMs = 8000): Promise<{ stdout: string; stderr: string }> {
  const result = await execFileAsync(
    "git",
    ["-C", rootDir, "--no-pager", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false", ...args],
    {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: MAX_LOG_BYTES,
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
        LC_ALL: "C",
      },
    },
  );
  return { stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

export function analyzeGitSummary(history: GitHistory): GitSummary {
  const summary: GitSummary = {
    enabled: history.enabled,
    commitsInspected: history.commitsInspected,
    deletedPathCount: history.deletedPaths.length,
    renamedPathCount: history.renamedPaths.length,
  };
  if (history.reason) summary.reason = history.reason;
  if (history.headCommit) summary.headCommit = history.headCommit;
  if (history.headSubject) summary.headSubject = history.headSubject;
  return summary;
}

export function emptyGitHistory(reason: string): GitHistory {
  return {
    enabled: false,
    reason,
    commitsInspected: 0,
    changes: [],
    deletedPaths: [],
    renamedPaths: [],
    lastCommitByPath: {},
  };
}

/**
 * Inspect Git metadata using read-only plumbing commands. No repo scripts,
 * hooks, filters, or content from the scanned repository are executed.
 */
export async function inspectGitHistory(rootDir: string, instructionPaths: string[] = [], maxCommits = 200): Promise<GitHistory> {
  try {
    await lstat(join(rootDir, ".git"));
  } catch {
    return emptyGitHistory("No .git metadata found at the repository root.");
  }

  let headCommit: string | undefined;
  let headTimestamp: number | undefined;
  let headSubject: string | undefined;
  try {
    const head = await runGit(rootDir, ["log", "-n", "1", `--format=%H${GIT_FIELDS}%ct${GIT_FIELDS}%s`], 5000);
    const line = head.stdout.trim();
    if (!line) return emptyGitHistory("Git repository has no commits.");
    const [hash, ct, subject] = line.split(GIT_FIELDS);
    headCommit = hash || undefined;
    headTimestamp = ct ? Number.parseInt(ct, 10) : undefined;
    headSubject = (subject ?? "").slice(0, 200);
  } catch (error) {
    return emptyGitHistory(`Git history unavailable: ${errorMessage(error).split(/\r?\n/)[0]?.slice(0, 200) ?? "git failed"}`);
  }

  const interesting = new Set(instructionPaths.map((p) => toPosix(p)));
  const changes: GitChange[] = [];
  const deleted = new Set<string>();
  const renamed: GitRename[] = [];
  const lastCommitByPath: Record<string, { commit: string; timestamp: number }> = {};
  let commitsInspected = 0;

  try {
    const log = await runGit(
      rootDir,
      ["log", `-n`, String(Math.max(1, Math.min(maxCommits, 500))), "--find-renames=50%", "--name-status", "--no-color", `--format=${COMMIT_PREFIX}%H${GIT_FIELDS}%ct${GIT_FIELDS}%s`],
      10000,
    );
    let current: { commit: string; timestamp: number; subject: string } | null = null;
    for (const rawLine of log.stdout.replace(/\r\n/g, "\n").split("\n")) {
      const line = rawLine.replace(/\r$/, "");
      if (line.startsWith(COMMIT_PREFIX)) {
        const [commit, ct, subject] = line.slice(COMMIT_PREFIX.length).split(GIT_FIELDS);
        if (!commit) {
          current = null;
          continue;
        }
        current = { commit, timestamp: Number.parseInt(ct ?? "0", 10) || 0, subject: (subject ?? "").slice(0, 200) };
        commitsInspected += 1;
        continue;
      }
      if (!current || !line.trim()) continue;
      const parts = line.split("\t");
      const statusRaw = parts[0] ?? "";
      const code = statusRaw.charAt(0).toUpperCase();
      if (!code || !["A", "M", "D", "R", "C", "T", "U"].includes(code)) continue;
      if ((code === "R" || code === "C") && parts.length >= 3) {
        const oldPath = toPosix(parts[1] ?? "");
        const newPath = toPosix(parts[2] ?? "");
        if (!oldPath || !newPath) continue;
        changes.push({ ...current, status: code, path: newPath, oldPath });
        if (code === "R") renamed.push({ from: oldPath, to: newPath, commit: current.commit, timestamp: current.timestamp });
        if (code === "R") deleted.add(oldPath);
        if (interesting.has(newPath) && !lastCommitByPath[newPath]) {
          lastCommitByPath[newPath] = { commit: current.commit, timestamp: current.timestamp };
        }
        if (interesting.has(oldPath) && !lastCommitByPath[oldPath]) {
          lastCommitByPath[oldPath] = { commit: current.commit, timestamp: current.timestamp };
        }
      } else if (parts.length >= 2) {
        const filePath = toPosix(parts[1] ?? "");
        if (!filePath) continue;
        changes.push({ ...current, status: code, path: filePath });
        if (code === "D") deleted.add(filePath);
        if (interesting.has(filePath) && !lastCommitByPath[filePath]) {
          lastCommitByPath[filePath] = { commit: current.commit, timestamp: current.timestamp };
        }
      }
    }
  } catch (error) {
    return emptyGitHistory(`Git log could not be inspected: ${errorMessage(error).split(/\r?\n/)[0]?.slice(0, 200) ?? "git failed"}`);
  }

  // Files untouched within the inspected window: ask Git for their latest commit directly.
  for (const path of Array.from(interesting).slice(0, 60)) {
    if (lastCommitByPath[path]) continue;
    try {
      const result = await runGit(rootDir, ["log", "-n", "1", "--format=%H\x1f%ct", "--", path], 4000);
      const [commit, ct] = result.stdout.trim().split(GIT_FIELDS);
      if (commit) {
        lastCommitByPath[path] = { commit, timestamp: Number.parseInt(ct ?? "0", 10) || 0 };
      }
    } catch {
      // Missing/untracked files simply have no last-commit metadata.
    }
  }

  return {
    enabled: true,
    headCommit,
    headTimestamp,
    headSubject,
    commitsInspected,
    changes,
    deletedPaths: Array.from(deleted).sort(),
    renamedPaths: renamed,
    lastCommitByPath,
  };
}
