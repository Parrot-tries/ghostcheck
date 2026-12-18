import { afterEach, describe, expect, it } from "vitest";
import { join } from "node:path";
import { GhostcheckStore } from "@ghostcheck/core";
import { runScan } from "@ghostcheck/analyzer";
import { fixturePath, makeTempDir, removeDir } from "./helpers.js";

const dirs: string[] = [];
const stores: GhostcheckStore[] = [];
afterEach(() => {
  while (stores.length > 0) stores.pop()!.close();
  while (dirs.length > 0) removeDir(dirs.pop()!);
});

function openStore(): GhostcheckStore {
  const dir = makeTempDir("store");
  dirs.push(dir);
  const store = new GhostcheckStore(join(dir, "state", "ghostcheck.db"));
  stores.push(store);
  return store;
}

describe("GhostcheckStore", () => {
  it("deduplicates repositories by source type, uri and name and counts scans", () => {
    const store = openStore();
    const first = store.ensureRepo("sample-repo", "local", "C:/repos/sample");
    const again = store.ensureRepo("sample-repo", "local", "C:/repos/sample");
    expect(again.id).toBe(first.id);
    const other = store.ensureRepo("sample-repo", "local", "C:/repos/other");
    expect(other.id).not.toBe(first.id);
    const zip = store.ensureRepo("sample-repo", "zip", null);
    expect(zip.id).not.toBe(first.id);
    expect(store.getRepo(first.id)?.scanCount).toBe(0);
    store.createScan({ repoId: first.id, sourceType: "local", sourceUri: "C:/repos/sample" });
    store.createScan({ repoId: first.id, sourceType: "local", sourceUri: "C:/repos/sample" });
    expect(store.getRepo(first.id)?.scanCount).toBe(2);
    expect(store.getRepo(first.id)?.lastScanAt).not.toBeNull();
    expect(store.listScans({ repoId: other.id })).toHaveLength(0);
    expect(store.listRepos().find((repo) => repo.id === first.id)?.scanCount).toBe(2);
  });

  it("tracks scan lifecycle, cancellation requests and interrupted-scan recovery", () => {
    const store = openStore();
    const repo = store.ensureRepo("repo", "local", "/tmp/repo");
    const scan = store.createScan({ repoId: repo.id, sourceType: "local", sourceUri: "/tmp/repo" });
    expect(scan).toMatchObject({ status: "queued", progress: 0, stage: "Queued", cancelRequested: false });
    store.updateScan(scan.id, { status: "running", stage: "Scanning", progress: 40, startedAt: "2026-01-01T00:00:00.000Z" });
    expect(store.requestCancel(scan.id)).toBe(true);
    expect(store.isCancelRequested(scan.id)).toBe(true);
    expect(store.getScan(scan.id)?.cancelRequested).toBe(true);

    const second = store.createScan({ repoId: repo.id, sourceType: "local", sourceUri: "/tmp/repo", status: "running" });
    const done = store.createScan({ repoId: repo.id, sourceType: "local", sourceUri: "/tmp/repo" });
    store.updateScan(done.id, { status: "completed", progress: 100 });
    expect(store.requestCancel(done.id)).toBe(false);
    expect(store.recoverInterruptedScans()).toBe(2);
    const recovered = store.getScan(second.id);
    expect(recovered?.status).toBe("failed");
    expect(recovered?.error).toMatch(/interrupted/i);
    expect(store.getScan(scan.id)?.status).toBe("failed");
    expect(store.getScan(done.id)?.status).toBe("completed");
    expect(store.recoverInterruptedScans()).toBe(0);
  });

  it("persists a real scan report, snapshots, review audit trail and settings", async () => {
    const store = openStore();
    const dir = makeTempDir("store-data");
    dirs.push(dir);
    const repo = store.ensureRepo("sample-repo", "local", fixturePath("sample-repo"));
    const scan = store.createScan({ id: "scan-test-1", repoId: repo.id, sourceType: "local", sourceUri: fixturePath("sample-repo") });
    const { report, snapshots } = await runScan({
      sourcePath: fixturePath("sample-repo"),
      sourceType: "local",
      scanId: scan.id,
      useRepoConfigFile: false,
      configPatch: { gitHistory: false },
    });
    expect(store.getReport(scan.id)).toBeNull();
    store.saveScanReport(report, snapshots);

    const saved = store.getScan(scan.id);
    expect(saved).toMatchObject({ status: "completed", progress: 100, stage: "Completed", error: null });
    expect(saved?.summary?.findings).toBe(report.findings.length);
    const loaded = store.getReport(scan.id);
    expect(loaded?.summary).toEqual(report.summary);
    expect(loaded?.findings.map((f) => f.id)).toEqual(report.findings.map((f) => f.id));
    expect(store.listInstructionSnapshots(scan.id)["AGENTS.md"]).toContain("Use npm to install dependencies");
    expect(store.getInstructionSnapshot(scan.id, "CLAUDE.md")).toContain("Use pnpm");
    expect(store.getInstructionSnapshot(scan.id, "missing.md")).toBeNull();

    const target = report.findings.find((f) => f.ruleId === "package-manager-mismatch")!;
    const accepted = store.reviewFinding(scan.id, target.id, "accepted", "  migrated to pnpm  ");
    expect(accepted?.finding.verificationStatus).toBe("accepted");
    expect(accepted?.action).toMatchObject({ findingId: target.id, action: "accepted", note: "migrated to pnpm" });
    expect(store.getReport(scan.id)?.findings.find((f) => f.id === target.id)?.verificationStatus).toBe("accepted");
    expect(store.getFinding(scan.id, target.id)?.verificationStatus).toBe("accepted");

    const rejected = store.reviewFinding(scan.id, target.id, "rejected", "");
    expect(rejected?.action.note).toBeNull();
    const reset = store.reviewFinding(scan.id, target.id, "reset");
    expect(reset?.finding.verificationStatus).toBe("unverified");
    expect(store.getReport(scan.id)?.findings.find((f) => f.id === target.id)?.verificationStatus).toBe("unverified");
    const trail = store.listReviewActions(scan.id);
    expect(trail.map((action) => action.action)).toEqual(["accepted", "rejected", "reset"]);
    expect(trail[0]?.note).toBe("migrated to pnpm");
    expect(store.reviewFinding(scan.id, "gc-missing", "accepted")).toBeNull();
    expect(store.getLatestFinding(target.id)?.scan.id).toBe(scan.id);
    expect(store.getLatestFinding(target.id)?.finding.verificationStatus).toBe("unverified");

    expect(store.getSetting("missing", { fallback: true })).toEqual({ fallback: true });
    store.setSetting("defaultConfig", { maxFiles: 99 });
    store.setSetting("defaultConfig", { maxFiles: 123 });
    expect(store.getSetting("defaultConfig", {})).toEqual({ maxFiles: 123 });
  });

  it("deletes terminal scans with all normalized rows and refuses active scans", async () => {
    const store = openStore();
    const dir = makeTempDir("delete-scan");
    dirs.push(dir);
    const repo = store.ensureRepo("sample-repo", "local", fixturePath("sample-repo"));
    const scan = store.createScan({ id: "scan-delete-1", repoId: repo.id, sourceType: "local", sourceUri: fixturePath("sample-repo") });
    const { report, snapshots } = await runScan({
      sourcePath: fixturePath("sample-repo"),
      sourceType: "local",
      scanId: scan.id,
      useRepoConfigFile: false,
      configPatch: { gitHistory: false },
    });
    store.saveScanReport(report, snapshots);
    const target = report.findings[0]!;
    store.reviewFinding(scan.id, target.id, "accepted", "checked");
    expect(store.listReviewActions(scan.id)).toHaveLength(1);
    expect(store.listInstructionSnapshots(scan.id)["AGENTS.md"]).toBeDefined();

    const active = store.createScan({ id: "scan-active-1", repoId: repo.id, sourceType: "local", sourceUri: fixturePath("sample-repo"), status: "running" });
    expect(store.deleteScan(active.id)).toBe("active");
    expect(store.getScan(active.id)).not.toBeNull();
    expect(store.deleteScan("scan-missing")).toBe("not_found");

    expect(store.deleteScan(scan.id)).toBe("deleted");
    expect(store.getScan(scan.id)).toBeNull();
    expect(store.getReport(scan.id)).toBeNull();
    expect(store.getRepo(repo.id)?.scanCount).toBe(1);
    expect(store.listReviewActions(scan.id)).toEqual([]);
    expect(store.listInstructionSnapshots(scan.id)).toEqual({});
    expect(store.getLatestFinding(target.id)).toBeNull();
    expect(store.deleteScan(scan.id)).toBe("not_found");
  });

  it("prunes older terminal scans per repository while preserving the newest keep count and active scans", () => {
    const store = openStore();
    const repoA = store.ensureRepo("repo-a", "local", "C:/repos/a");
    const repoB = store.ensureRepo("repo-b", "local", "C:/repos/b");
    const add = (id: string, repoId: string, status: "completed" | "failed" | "cancelled" | "running" | "queued", sourceUri: string) => {
      store.createScan({ id, repoId, sourceType: "local", sourceUri, status });
      if (status !== "queued" && status !== "running") {
        store.updateScan(id, { status, progress: 100, stage: "Completed", completedAt: "2026-01-01T00:00:00.000Z" });
      }
      return id;
    };
    add("scan-a-1", repoA.id, "completed", "C:/repos/a");
    add("scan-a-2", repoA.id, "failed", "C:/repos/a");
    add("scan-a-3", repoA.id, "cancelled", "C:/repos/a");
    add("scan-a-4", repoA.id, "completed", "C:/repos/a");
    add("scan-a-active", repoA.id, "running", "C:/repos/a");
    add("scan-b-1", repoB.id, "completed", "C:/repos/b");
    add("scan-b-2", repoB.id, "completed", "C:/repos/b");
    add("scan-b-queued", repoB.id, "queued", "C:/repos/b");

    const preview = store.pruneScans({ keep: 2, dryRun: true });
    expect(preview.map((scan) => scan.id).sort()).toEqual(["scan-a-1", "scan-a-2"]);
    expect(store.getScan("scan-a-1")).not.toBeNull();
    expect(store.pruneScans({ keep: 2, repoId: repoB.id, dryRun: true })).toEqual([]);

    const removed = store.pruneScans({ keep: 1 });
    expect(removed.map((scan) => scan.id).sort()).toEqual(["scan-a-1", "scan-a-2", "scan-a-3", "scan-b-1"]);
    expect(store.getScan("scan-a-4")).not.toBeNull();
    expect(store.getScan("scan-a-active")).not.toBeNull();
    expect(store.getScan("scan-a-1")).toBeNull();
    expect(store.getScan("scan-b-2")).not.toBeNull();
    expect(store.getScan("scan-b-queued")).not.toBeNull();
    expect(store.pruneScans({ keep: 0, dryRun: true }).map((scan) => scan.id).sort()).toEqual(["scan-a-4", "scan-b-2"]);
    expect(store.pruneScans({ keep: 0, repoId: repoA.id }).map((scan) => scan.id)).toEqual(["scan-a-4"]);
    expect(store.getScan("scan-a-4")).toBeNull();
    expect(store.getScan("scan-a-active")).not.toBeNull();
    expect(store.getScan("scan-b-2")).not.toBeNull();
    expect(store.pruneScans({ keep: 1 })).toEqual([]);
    expect(() => store.pruneScans({ keep: -1 })).toThrow(RangeError);
    expect(() => store.pruneScans({ keep: 1.5 })).toThrow(RangeError);
  });

  it("reopens an existing database file without losing records", () => {
    const dir = makeTempDir("reopen");
    dirs.push(dir);
    const dbPath = join(dir, "ghostcheck.db");
    const first = new GhostcheckStore(dbPath);
    const repo = first.ensureRepo("persisted", "zip", null);
    const scan = first.createScan({ repoId: repo.id, sourceType: "zip", sourceUri: null });
    first.setSetting("defaultConfig", { maxFiles: 77 });
    first.close();
    const second = new GhostcheckStore(dbPath);
    stores.push(second);
    expect(second.getRepo(repo.id)?.name).toBe("persisted");
    expect(second.getScan(scan.id)?.status).toBe("queued");
    expect(second.getSetting("defaultConfig", {})).toEqual({ maxFiles: 77 });
  });
});
