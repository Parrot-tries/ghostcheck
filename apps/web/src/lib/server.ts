import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { GhostcheckConfig, ScanReport, SourceType } from "@ghostcheck/shared";
import { SCHEMA_VERSION } from "@ghostcheck/shared";
import {
  DEFAULT_CONFIG,
  GhostcheckStore,
  ScanCancelledError,
  ScanTimeoutError,
  errorMessage,
  extractZipSafely,
  resolveConfig,
} from "@ghostcheck/core";
import { TOOL_VERSION, runScan } from "@ghostcheck/analyzer";
import { nowIso } from "@ghostcheck/core";

const DATA_ROOT = resolve(process.env.GHOSTCHECK_DATA_DIR ?? join(process.cwd(), ".ghostcheck"));
const DB_PATH = process.env.GHOSTCHECK_DB_PATH ?? join(DATA_ROOT, "ghostcheck.db");
const UPLOAD_DIR = join(DATA_ROOT, "uploads");
const WORK_DIR = join(DATA_ROOT, "work");
const SETTINGS_KEY = "defaultConfig";
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

interface RunnerHandle {
  store: GhostcheckStore;
  active: Map<string, AbortController>;
}

interface StoreGlobal {
  __ghostcheckRunner?: RunnerHandle;
}

function getHandle(): RunnerHandle {
  const g = globalThis as unknown as StoreGlobal;
  if (!g.__ghostcheckRunner) {
    const store = new GhostcheckStore(DB_PATH);
    const recovered = store.recoverInterruptedScans();
    if (recovered > 0) {
      console.warn(`[ghostcheck] Marked ${recovered} interrupted scan(s) as failed after server start.`);
    }
    g.__ghostcheckRunner = { store, active: new Map() };
  }
  return g.__ghostcheckRunner;
}

export function getStore(): GhostcheckStore {
  return getHandle().store;
}

export function dataPaths(): { root: string; uploads: string; work: string; db: string } {
  return { root: DATA_ROOT, uploads: UPLOAD_DIR, work: WORK_DIR, db: DB_PATH };
}

export function getStoredConfig(): GhostcheckConfig {
  const store = getStore();
  const raw = store.getSetting<Record<string, unknown>>(SETTINGS_KEY, {});
  try {
    return resolveConfig(raw);
  } catch {
    return { ...DEFAULT_CONFIG, disabledRules: [], severityOverrides: {}, ignore: [] };
  }
}

export function saveStoredConfig(input: unknown): GhostcheckConfig {
  const config = resolveConfig(input as Record<string, unknown>);
  getStore().setSetting(SETTINGS_KEY, config);
  return config;
}

export function resetStoredConfig(): GhostcheckConfig {
  const config = { ...DEFAULT_CONFIG, disabledRules: [], severityOverrides: {}, ignore: [] };
  getStore().setSetting(SETTINGS_KEY, config);
  return config;
}

export interface StartLocalScanInput {
  path: string;
  repoId?: string;
  configOverride?: Record<string, unknown>;
}

export async function startLocalScan(input: StartLocalScanInput): Promise<{ scanId: string; repoId: string }> {
  const rawPath = input.path.trim();
  if (!rawPath) throw new InputError("A repository directory path is required.");
  if (rawPath.length > 2000) throw new InputError("Repository path is too long.");
  const resolved = resolve(rawPath);
  let info;
  try {
    info = await stat(resolved);
  } catch {
    throw new InputError(`Path does not exist or cannot be read: ${resolved}`);
  }
  if (!info.isDirectory()) throw new InputError(`Path is not a directory: ${resolved}`);
  const store = getStore();
  const config = (input.configOverride ? resolveConfig({ ...getStoredConfig(), ...input.configOverride }) : getStoredConfig()) as unknown as Record<string, unknown>;
  const repo = input.repoId ? store.getRepo(input.repoId) : null;
  if (input.repoId && !repo) throw new InputError("Repository record not found.");
  if (repo && repo.sourceType !== "local") throw new InputError("This repository is not backed by a local directory. Upload an archive to scan it again.");
  const targetRepo = repo && repo.sourceUri ? repo : store.ensureRepo(resolved.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "repository", "local", resolved);
  const scan = store.createScan({ repoId: targetRepo.id, sourceType: "local", sourceUri: resolved, status: "queued", stage: "Queued" });
  launchJob({ scanId: scan.id, sourcePath: resolved, sourceType: "local", repoName: targetRepo.name, configPatch: config });
  return { scanId: scan.id, repoId: targetRepo.id };
}

export async function startZipScan(file: File): Promise<{ scanId: string; repoId: string }> {
  if (!file || typeof file.arrayBuffer !== "function") throw new InputError("A ZIP archive file is required.");
  if (file.size === 0) throw new InputError("Uploaded ZIP archive is empty.");
  if (file.size > MAX_UPLOAD_BYTES) throw new InputError(`Uploaded archive exceeds the ${MAX_UPLOAD_BYTES} byte limit.`);
  const originalName = (file.name || "upload.zip").replace(/[\\/]/g, "_").slice(0, 180);
  if (!/\.zip$/i.test(originalName)) throw new InputError("Only .zip archives are supported for upload.");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new InputError("File signature does not match a ZIP archive (expected PK header).");
  await mkdir(UPLOAD_DIR, { recursive: true });
  await mkdir(WORK_DIR, { recursive: true });
  const uploadId = randomUUID().replace(/-/g, "").slice(0, 12);
  const archivePath = join(UPLOAD_DIR, `${uploadId}.zip`);
  const extractDir = join(WORK_DIR, `zip-${uploadId}`);
  await writeFile(archivePath, bytes, { mode: 0o600 });
  try {
    await extractZipSafely(archivePath, extractDir);
  } catch (error) {
    await rm(archivePath, { force: true }).catch(() => undefined);
    await rm(extractDir, { recursive: true, force: true }).catch(() => undefined);
    throw new InputError(errorMessage(error));
  }
  const store = getStore();
  const baseName = originalName.replace(/\.zip$/i, "").replace(/[^A-Za-z0-9._ -]/g, "_").trim().slice(0, 80) || "uploaded-repository";
  const repo = store.ensureRepo(baseName, "zip", null);
  const scan = store.createScan({ repoId: repo.id, sourceType: "zip", sourceUri: null, status: "queued", stage: "Queued" });
  launchJob({
    scanId: scan.id,
    sourcePath: extractDir,
    sourceType: "zip",
    repoName: baseName,
    configPatch: getStoredConfig() as unknown as Record<string, unknown>,
    cleanupDir: extractDir,
    cleanupFiles: [archivePath],
  });
  return { scanId: scan.id, repoId: repo.id };
}

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

interface LaunchJobInput {
  scanId: string;
  sourcePath: string;
  sourceType: SourceType;
  repoName: string;
  configPatch?: Record<string, unknown>;
  cleanupDir?: string;
  cleanupFiles?: string[];
}

function launchJob(job: LaunchJobInput): void {
  const handle = getHandle();
  const controller = new AbortController();
  handle.active.set(job.scanId, controller);
  void (async () => {
    const { store } = handle;
    try {
      store.updateScan(job.scanId, { status: "running", stage: "Preparing scan", progress: 1, startedAt: nowIso(), error: null });
      const result = await runScan({
        sourcePath: job.sourcePath,
        sourceType: job.sourceType,
        scanId: job.scanId,
        repoName: job.repoName,
        configPatch: job.configPatch,
        useRepoConfigFile: true,
        shouldCancel: () => controller.signal.aborted || store.isCancelRequested(job.scanId),
        onProgress: (stage, progress) => {
          store.updateScan(job.scanId, { stage, progress });
        },
      });
      if (controller.signal.aborted || store.isCancelRequested(job.scanId)) throw new ScanCancelledError();
      store.saveScanReport(result.report, result.snapshots);
    } catch (error) {
      if (error instanceof ScanCancelledError) {
        store.updateScan(job.scanId, { status: "cancelled", stage: "Cancelled", completedAt: nowIso(), error: null });
      } else {
        const message = error instanceof ScanTimeoutError ? error.message : errorMessage(error);
        store.updateScan(job.scanId, { status: "failed", stage: "Failed", completedAt: nowIso(), error: message.slice(0, 1000) });
      }
    } finally {
      handle.active.delete(job.scanId);
      if (job.cleanupDir) await rm(job.cleanupDir, { recursive: true, force: true }).catch(() => undefined);
      for (const file of job.cleanupFiles ?? []) await rm(file, { force: true }).catch(() => undefined);
    }
  })();
}

export function requestScanCancel(scanId: string): boolean {
  const handle = getHandle();
  const scan = handle.store.getScan(scanId);
  if (!scan || (scan.status !== "queued" && scan.status !== "running")) return false;
  const requested = handle.store.requestCancel(scanId);
  const controller = handle.active.get(scanId);
  if (controller) controller.abort();
  return requested;
}

export function buildEmptyReportPlaceholder(): Pick<ScanReport, "schemaVersion" | "toolVersion"> {
  return { schemaVersion: SCHEMA_VERSION, toolVersion: TOOL_VERSION };
}

export function dataDirectoryExists(): boolean {
  return existsSync(DATA_ROOT);
}
