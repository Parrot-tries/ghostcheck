import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  Finding,
  RepoRecord,
  ReviewAction,
  ScanRecord,
  ScanReport,
  ScanStatus,
  ScanSummary,
  Severity,
  SourceType,
  VerificationStatus,
} from "@ghostcheck/shared";
import { SEVERITY_ORDER } from "@ghostcheck/shared";
import { nowIso } from "./util.js";

type SqlValue = string | number | null | Uint8Array;

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial_schema",
    sql: `
      CREATE TABLE IF NOT EXISTS repos (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        source_type TEXT NOT NULL,
        source_uri TEXT,
        created_at TEXT NOT NULL,
        last_scan_at TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_repos_identity
        ON repos(source_type, IFNULL(source_uri, ''), name);

      CREATE TABLE IF NOT EXISTS scans (
        id TEXT PRIMARY KEY,
        repo_id TEXT NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        progress REAL NOT NULL DEFAULT 0,
        stage TEXT,
        error TEXT,
        source_type TEXT NOT NULL,
        source_uri TEXT,
        created_at TEXT NOT NULL,
        started_at TEXT,
        completed_at TEXT,
        cancel_requested INTEGER NOT NULL DEFAULT 0,
        summary_json TEXT,
        report_json TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_scans_repo_created ON scans(repo_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_scans_created ON scans(created_at DESC);

      CREATE TABLE IF NOT EXISTS instructions (
        id TEXT NOT NULL,
        scan_id TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL,
        line_start INTEGER NOT NULL,
        line_end INTEGER NOT NULL,
        category TEXT NOT NULL,
        value TEXT NOT NULL,
        original_text TEXT NOT NULL,
        extraction_confidence REAL NOT NULL,
        PRIMARY KEY (scan_id, id)
      );
      CREATE INDEX IF NOT EXISTS idx_instructions_scan_file ON instructions(scan_id, file_path);

      CREATE TABLE IF NOT EXISTS instruction_files (
        scan_id TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
        path TEXT NOT NULL,
        content TEXT NOT NULL,
        PRIMARY KEY (scan_id, path)
      );

      CREATE TABLE IF NOT EXISTS findings (
        id TEXT NOT NULL,
        scan_id TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
        rule_id TEXT NOT NULL,
        family TEXT NOT NULL,
        title TEXT NOT NULL,
        severity TEXT NOT NULL,
        file_path TEXT NOT NULL,
        line_start INTEGER NOT NULL,
        line_end INTEGER NOT NULL,
        original_text TEXT NOT NULL,
        explanation TEXT NOT NULL,
        evidence_json TEXT NOT NULL,
        explanation_confidence TEXT NOT NULL,
        suggested_correction_json TEXT NOT NULL,
        verification_status TEXT NOT NULL DEFAULT 'unverified',
        review_note TEXT,
        reviewed_at TEXT,
        PRIMARY KEY (scan_id, id)
      );
      CREATE INDEX IF NOT EXISTS idx_findings_scan_severity ON findings(scan_id, severity);
      CREATE INDEX IF NOT EXISTS idx_findings_id ON findings(id);

      CREATE TABLE IF NOT EXISTS review_actions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        finding_id TEXT NOT NULL,
        scan_id TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
        action TEXT NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_review_actions_scan ON review_actions(scan_id, created_at);

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
];

export interface CreateScanInput {
  id?: string;
  repoId: string;
  sourceType: SourceType;
  sourceUri: string | null;
  status?: ScanStatus;
  stage?: string;
}

export interface ReviewResult {
  finding: Finding;
  action: ReviewAction;
}

export class GhostcheckStore {
  private readonly db: DatabaseSync;

  constructor(readonly dbPath: string) {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    if (dbPath !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL;");
    }
    this.migrate();
  }

  private migrate(): void {
    const row = this.db.prepare("PRAGMA user_version").get() as { user_version?: number } | undefined;
    let current = Number(row?.user_version ?? 0);
    for (const migration of MIGRATIONS) {
      if (migration.version <= current) continue;
      this.execTransaction(() => {
        this.db.exec(migration.sql);
        this.db.exec(`PRAGMA user_version = ${migration.version}`);
      });
      current = migration.version;
    }
  }

  private execTransaction(work: () => void): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      work();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  // ---------------------------------------------------------------- repos

  ensureRepo(name: string, sourceType: SourceType, sourceUri: string | null): RepoRecord {
    const cleanName = name.trim().slice(0, 120) || "repository";
    const existing = this.db
      .prepare("SELECT * FROM repos WHERE source_type = ? AND IFNULL(source_uri, '') = ? AND name = ?")
      .get(sourceType, sourceUri ?? "", cleanName) as Record<string, unknown> | undefined;
    if (existing) {
      return {
        id: String(existing.id),
        name: String(existing.name),
        sourceType: String(existing.source_type) as SourceType,
        sourceUri: existing.source_uri === null ? null : String(existing.source_uri),
        createdAt: String(existing.created_at),
        lastScanAt: existing.last_scan_at === null ? null : String(existing.last_scan_at),
        scanCount: 0,
      };
    }
    const id = `repo-${randomUUID().slice(0, 8)}`;
    const createdAt = nowIso();
    this.db
      .prepare("INSERT INTO repos (id, name, source_type, source_uri, created_at, last_scan_at) VALUES (?, ?, ?, ?, ?, NULL)")
      .run(id, cleanName, sourceType, sourceUri, createdAt);
    return { id, name: cleanName, sourceType, sourceUri, createdAt, lastScanAt: null, scanCount: 0 };
  }

  listRepos(): RepoRecord[] {
    const rows = this.db
      .prepare(
        `SELECT r.*, (SELECT COUNT(*) FROM scans s WHERE s.repo_id = r.id) AS scan_count
         FROM repos r ORDER BY COALESCE(r.last_scan_at, r.created_at) DESC, r.id ASC`,
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      sourceType: String(row.source_type) as SourceType,
      sourceUri: row.source_uri === null ? null : String(row.source_uri),
      createdAt: String(row.created_at),
      lastScanAt: row.last_scan_at === null ? null : String(row.last_scan_at),
      scanCount: Number(row.scan_count ?? 0),
    }));
  }

  getRepo(repoId: string): RepoRecord | null {
    const row = this.db
      .prepare(
        `SELECT r.*, (SELECT COUNT(*) FROM scans s WHERE s.repo_id = r.id) AS scan_count
         FROM repos r WHERE r.id = ?`,
      )
      .get(repoId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      sourceType: String(row.source_type) as SourceType,
      sourceUri: row.source_uri === null ? null : String(row.source_uri),
      createdAt: String(row.created_at),
      lastScanAt: row.last_scan_at === null ? null : String(row.last_scan_at),
      scanCount: Number(row.scan_count ?? 0),
    };
  }

  // ---------------------------------------------------------------- scans

  createScan(input: CreateScanInput): ScanRecord {
    const id = input.id ?? `scan-${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const createdAt = nowIso();
    this.execTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO scans (id, repo_id, status, progress, stage, error, source_type, source_uri, created_at, cancel_requested)
           VALUES (?, ?, ?, 0, ?, NULL, ?, ?, ?, 0)`,
        )
        .run(id, input.repoId, input.status ?? "queued", input.stage ?? "Queued", input.sourceType, input.sourceUri, createdAt);
      this.db.prepare("UPDATE repos SET last_scan_at = ? WHERE id = ?").run(createdAt, input.repoId);
    });
    const record = this.getScan(id);
    if (!record) throw new Error("Failed to create scan record");
    return record;
  }

  updateScan(
    scanId: string,
    patch: { status?: ScanStatus; progress?: number; stage?: string | null; error?: string | null; startedAt?: string | null; completedAt?: string | null },
  ): void {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    if (patch.status !== undefined) {
      sets.push("status = ?");
      params.push(patch.status);
    }
    if (patch.progress !== undefined) {
      sets.push("progress = ?");
      params.push(Math.max(0, Math.min(100, patch.progress)));
    }
    if (patch.stage !== undefined) {
      sets.push("stage = ?");
      params.push(patch.stage);
    }
    if (patch.error !== undefined) {
      sets.push("error = ?");
      params.push(patch.error);
    }
    if (patch.startedAt !== undefined) {
      sets.push("started_at = ?");
      params.push(patch.startedAt);
    }
    if (patch.completedAt !== undefined) {
      sets.push("completed_at = ?");
      params.push(patch.completedAt);
    }
    if (sets.length === 0) return;
    params.push(scanId);
    this.db.prepare(`UPDATE scans SET ${sets.join(", ")} WHERE id = ?`).run(...params);
  }

  requestCancel(scanId: string): boolean {
    const result = this.db
      .prepare("UPDATE scans SET cancel_requested = 1 WHERE id = ? AND status IN ('queued', 'running')")
      .run(scanId);
    return Number(result.changes) > 0;
  }

  isCancelRequested(scanId: string): boolean {
    const row = this.db.prepare("SELECT cancel_requested FROM scans WHERE id = ?").get(scanId) as { cancel_requested?: number } | undefined;
    return Number(row?.cancel_requested ?? 0) === 1;
  }

  recoverInterruptedScans(): number {
    const now = nowIso();
    const result = this.db
      .prepare(
        `UPDATE scans SET status = 'failed', error = 'Processing was interrupted by a server restart. Start a new scan.',
         completed_at = ?, stage = 'Interrupted' WHERE status IN ('queued', 'running')`,
      )
      .run(now);
    return Number(result.changes);
  }

  saveScanReport(report: ScanReport, snapshots: Record<string, string>): void {
    const summaryJson = JSON.stringify(report.summary);
    const reportJson = JSON.stringify(report);
    this.execTransaction(() => {
      this.db.prepare("DELETE FROM instructions WHERE scan_id = ?").run(report.scanId);
      this.db.prepare("DELETE FROM findings WHERE scan_id = ?").run(report.scanId);
      this.db.prepare("DELETE FROM instruction_files WHERE scan_id = ?").run(report.scanId);

      const insertInstruction = this.db.prepare(
        `INSERT INTO instructions (id, scan_id, file_path, line_start, line_end, category, value, original_text, extraction_confidence)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const instruction of report.instructions) {
        insertInstruction.run(
          instruction.id,
          report.scanId,
          instruction.filePath,
          instruction.lineStart,
          instruction.lineEnd,
          instruction.category,
          instruction.value,
          instruction.originalText,
          instruction.extractionConfidence,
        );
      }

      const insertFinding = this.db.prepare(
        `INSERT INTO findings (id, scan_id, rule_id, family, title, severity, file_path, line_start, line_end, original_text,
           explanation, evidence_json, explanation_confidence, suggested_correction_json, verification_status, review_note, reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unverified', NULL, NULL)`,
      );
      for (const finding of report.findings) {
        insertFinding.run(
          finding.id,
          report.scanId,
          finding.ruleId,
          finding.family,
          finding.title,
          finding.severity,
          finding.filePath,
          finding.lineStart,
          finding.lineEnd,
          finding.originalText,
          finding.explanation,
          JSON.stringify(finding.evidence),
          finding.confidence.level,
          JSON.stringify(finding.suggestedCorrection),
        );
      }

      const insertFile = this.db.prepare("INSERT INTO instruction_files (scan_id, path, content) VALUES (?, ?, ?)");
      for (const [path, content] of Object.entries(snapshots)) {
        insertFile.run(report.scanId, path, content);
      }

      this.db
        .prepare(
          `UPDATE scans SET status = 'completed', progress = 100, stage = 'Completed', error = NULL, completed_at = ?, summary_json = ?, report_json = ?
           WHERE id = ?`,
        )
        .run(nowIso(), summaryJson, reportJson, report.scanId);
    });
  }

  getScan(scanId: string): ScanRecord | null {
    const row = this.db
      .prepare(
        `SELECT s.*, r.name AS repo_name FROM scans s JOIN repos r ON r.id = s.repo_id WHERE s.id = ?`,
      )
      .get(scanId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.mapScanRow(row);
  }

  private mapScanRow(row: Record<string, unknown>): ScanRecord {
    let summary: ScanSummary | null = null;
    if (typeof row.summary_json === "string") {
      try {
        summary = JSON.parse(row.summary_json) as ScanSummary;
      } catch {
        summary = null;
      }
    }
    return {
      id: String(row.id),
      repoId: String(row.repo_id),
      repoName: String(row.repo_name),
      sourceType: String(row.source_type) as SourceType,
      sourceUri: row.source_uri === null ? null : String(row.source_uri),
      status: String(row.status) as ScanStatus,
      progress: Number(row.progress ?? 0),
      stage: row.stage === null ? null : String(row.stage),
      error: row.error === null ? null : String(row.error),
      createdAt: String(row.created_at),
      startedAt: row.started_at === null ? null : String(row.started_at),
      completedAt: row.completed_at === null ? null : String(row.completed_at),
      cancelRequested: Number(row.cancel_requested ?? 0) === 1,
      summary,
    };
  }

  listScans(options: { repoId?: string; limit?: number } = {}): ScanRecord[] {
    const limit = Math.max(1, Math.min(options.limit ?? 50, 200));
    const rows = options.repoId
      ? (this.db
          .prepare(
            `SELECT s.*, r.name AS repo_name FROM scans s JOIN repos r ON r.id = s.repo_id
             WHERE s.repo_id = ? ORDER BY s.created_at DESC, s.id DESC LIMIT ?`,
          )
          .all(options.repoId, limit) as Array<Record<string, unknown>>)
      : (this.db
          .prepare(
            `SELECT s.*, r.name AS repo_name FROM scans s JOIN repos r ON r.id = s.repo_id
             ORDER BY s.created_at DESC, s.id DESC LIMIT ?`,
          )
          .all(limit) as Array<Record<string, unknown>>);
    return rows.map((row) => this.mapScanRow(row));
  }

  getReport(scanId: string): ScanReport | null {
    const row = this.db.prepare("SELECT report_json FROM scans WHERE id = ?").get(scanId) as { report_json?: string | null } | undefined;
    if (!row?.report_json) return null;
    try {
      return JSON.parse(row.report_json) as ScanReport;
    } catch {
      return null;
    }
  }

  getFinding(scanId: string, findingId: string): Finding | null {
    const row = this.db
      .prepare("SELECT verification_status, review_note, reviewed_at FROM findings WHERE scan_id = ? AND id = ?")
      .get(scanId, findingId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const report = this.getReport(scanId);
    if (!report) return null;
    const finding = report.findings.find((item) => item.id === findingId);
    if (!finding) return null;
    finding.verificationStatus = String(row.verification_status) as VerificationStatus;
    return finding;
  }

  getLatestFinding(findingId: string): { scan: ScanRecord; finding: Finding } | null {
    const row = this.db
      .prepare(
        `SELECT s.id AS scan_id FROM findings f JOIN scans s ON s.id = f.scan_id
         WHERE f.id = ? AND s.status = 'completed' ORDER BY s.created_at DESC, s.id DESC LIMIT 1`,
      )
      .get(findingId) as { scan_id?: string } | undefined;
    if (!row?.scan_id) return null;
    const scan = this.getScan(row.scan_id);
    if (!scan) return null;
    const report = this.getReport(row.scan_id);
    const finding = report?.findings.find((item) => item.id === findingId);
    if (!finding) return null;
    finding.verificationStatus = this.getVerificationStatus(row.scan_id, findingId);
    return { scan, finding };
  }

  private getVerificationStatus(scanId: string, findingId: string): VerificationStatus {
    const row = this.db
      .prepare("SELECT verification_status FROM findings WHERE scan_id = ? AND id = ?")
      .get(scanId, findingId) as { verification_status?: string } | undefined;
    return (row?.verification_status ?? "unverified") as VerificationStatus;
  }

  listInstructionSnapshots(scanId: string): Record<string, string> {
    const rows = this.db
      .prepare("SELECT path, content FROM instruction_files WHERE scan_id = ? ORDER BY path ASC")
      .all(scanId) as Array<{ path: string; content: string }>;
    const snapshots: Record<string, string> = {};
    for (const row of rows) snapshots[row.path] = row.content;
    return snapshots;
  }

  getInstructionSnapshot(scanId: string, path: string): string | null {
    const row = this.db
      .prepare("SELECT content FROM instruction_files WHERE scan_id = ? AND path = ?")
      .get(scanId, path) as { content?: string } | undefined;
    return row?.content ?? null;
  }

  reviewFinding(scanId: string, findingId: string, action: "accepted" | "rejected" | "reset", note?: string): ReviewResult | null {
    const report = this.getReport(scanId);
    if (!report) return null;
    const finding = report.findings.find((item) => item.id === findingId);
    if (!finding) return null;
    const now = nowIso();
    const status: VerificationStatus = action === "accepted" ? "accepted" : action === "rejected" ? "rejected" : "unverified";
    const cleanNote = note?.trim() ? note.trim().slice(0, 500) : null;
    this.execTransaction(() => {
      this.db
        .prepare("UPDATE findings SET verification_status = ?, review_note = ?, reviewed_at = ? WHERE scan_id = ? AND id = ?")
        .run(status, cleanNote, action === "reset" ? null : now, scanId, findingId);
      this.db
        .prepare("INSERT INTO review_actions (finding_id, scan_id, action, note, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(findingId, scanId, action, cleanNote, now);
      finding.verificationStatus = status;
      this.db.prepare("UPDATE scans SET report_json = ? WHERE id = ?").run(JSON.stringify(report), scanId);
    });
    const row = this.db
      .prepare("SELECT id, finding_id, scan_id, action, note, created_at FROM review_actions WHERE scan_id = ? ORDER BY id DESC LIMIT 1")
      .get(scanId) as Record<string, unknown>;
    const audit: ReviewAction = {
      id: Number(row.id),
      findingId: String(row.finding_id),
      scanId: String(row.scan_id),
      action: String(row.action) as ReviewAction["action"],
      note: row.note === null ? null : String(row.note),
      createdAt: String(row.created_at),
    };
    return { finding, action: audit };
  }

  listReviewActions(scanId: string): ReviewAction[] {
    const rows = this.db
      .prepare("SELECT id, finding_id, scan_id, action, note, created_at FROM review_actions WHERE scan_id = ? ORDER BY id ASC")
      .all(scanId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: Number(row.id),
      findingId: String(row.finding_id),
      scanId: String(row.scan_id),
      action: String(row.action) as ReviewAction["action"],
      note: row.note === null ? null : String(row.note),
      createdAt: String(row.created_at),
    }));
  }

  // ---------------------------------------------------------------- retention

  /**
   * Delete a terminal scan and its normalized rows (instructions, findings,
   * snapshots, review audit). Active scans must be cancelled first so a
   * worker never writes into a deleted row mid-flight.
   */
  deleteScan(scanId: string): "deleted" | "not_found" | "active" {
    const row = this.db.prepare("SELECT status FROM scans WHERE id = ?").get(scanId) as { status?: string } | undefined;
    if (!row?.status) return "not_found";
    if (row.status === "queued" || row.status === "running") return "active";
    const result = this.db.prepare("DELETE FROM scans WHERE id = ?").run(scanId);
    return Number(result.changes) > 0 ? "deleted" : "not_found";
  }

  /**
   * Per-repository retention: keep the newest `keep` terminal scans for each
   * repository and return the older terminal scans selected for removal. When
   * `dryRun` is true nothing is deleted. Queued/running scans are never counted
   * or removed.
   */
  pruneScans(options: { keep: number; repoId?: string; dryRun?: boolean }): ScanRecord[] {
    const keep = options.keep;
    if (!Number.isInteger(keep) || keep < 0) throw new RangeError("keep must be a non-negative integer");
    const params: string[] = [];
    const repoFilter = options.repoId ? " AND s.repo_id = ?" : "";
    if (options.repoId) params.push(options.repoId);
    const rows = this.db
      .prepare(
        `SELECT s.*, r.name AS repo_name FROM scans s JOIN repos r ON r.id = s.repo_id
         WHERE s.status IN ('completed', 'failed', 'cancelled')${repoFilter}
         ORDER BY s.repo_id ASC, s.created_at DESC, s.id DESC`,
      )
      .all(...params) as Array<Record<string, unknown>>;
    const perRepoCount = new Map<string, number>();
    const obsolete: ScanRecord[] = [];
    for (const row of rows) {
      const repoId = String(row.repo_id);
      const rank = perRepoCount.get(repoId) ?? 0;
      perRepoCount.set(repoId, rank + 1);
      if (rank >= keep) obsolete.push(this.mapScanRow(row));
    }
    if (!options.dryRun && obsolete.length > 0) {
      this.execTransaction(() => {
        const remove = this.db.prepare("DELETE FROM scans WHERE id = ? AND status IN ('completed', 'failed', 'cancelled')");
        for (const scan of obsolete) remove.run(scan.id);
      });
    }
    return obsolete;
  }

  // ---------------------------------------------------------------- settings

  getSetting<T>(key: string, fallback: T): T {
    const row = this.db.prepare("SELECT value_json FROM settings WHERE key = ?").get(key) as { value_json?: string } | undefined;
    if (!row?.value_json) return fallback;
    try {
      return JSON.parse(row.value_json) as T;
    } catch {
      return fallback;
    }
  }

  setSetting(key: string, value: unknown): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), nowIso());
  }
}

export function emptySeverityCounts(): Record<Severity, number> {
  const counts = {} as Record<Severity, number>;
  for (const severity of SEVERITY_ORDER) counts[severity] = 0;
  return counts;
}
