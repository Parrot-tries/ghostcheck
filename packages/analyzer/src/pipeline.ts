import type {
  Finding,
  GhostcheckConfig,
  Instruction,
  InstructionFileSummary,
  RepoFacts,
  ScanComparison,
  ScanLimits,
  ScanReport,
  ScanSummary,
  SemanticStatus,
  Severity,
  SourceType,
  TransformStep,
} from "@ghostcheck/shared";
import { SCHEMA_VERSION, SEVERITY_ORDER } from "@ghostcheck/shared";
import {
  ScanCancelledError,
  ScanTimeoutError,
  analyzeGitSummary,
  classifyInstructionFile,
  detectRepositoryRoot,
  emptyGitHistory,
  errorMessage,
  ingestRepository,
  inspectGitHistory,
  instructionPriority,
  loadConfigFile,
  resolveConfig,
} from "@ghostcheck/core";
import type { IngestedRepository } from "@ghostcheck/core";
import { extractInstructionFile } from "./extract.js";
import type { ExtractedFile } from "./extract.js";
import { analyzeFacts, makeAnalysisContext } from "./facts.js";
import { buildRepositoryGraph } from "./graph.js";
import { runRuleEngine } from "./rules.js";
import type { RuleStatement } from "./rules-parse.js";

export const TOOL_VERSION = "0.1.0";
export const MAX_INSTRUCTIONS = 5000;

export interface RunScanOptions {
  sourcePath: string;
  sourceType: SourceType;
  scanId?: string;
  repoName?: string;
  configPatch?: Record<string, unknown>;
  /** Set to false to ignore a .ghostcheck.json file inside the scanned repository root. */
  useRepoConfigFile?: boolean;
  onProgress?: (stage: string, progress: number) => void;
  shouldCancel?: () => boolean;
  sourceUri?: string | null;
}

export interface RunScanResult {
  report: ScanReport;
  snapshots: Record<string, string>;
  instructionsByFile: Record<string, Instruction[]>;
}

function emptySeverityCounts(): Record<Severity, number> {
  const counts = {} as Record<Severity, number>;
  for (const severity of SEVERITY_ORDER) counts[severity] = 0;
  return counts;
}

function mergeConfigPatches(base: GhostcheckConfig, patch: Record<string, unknown> | undefined): GhostcheckConfig {
  if (!patch) return base;
  const merged = {
    ...base,
    ...patch,
    disabledRules: patch.disabledRules ?? base.disabledRules,
    severityOverrides: {
      ...base.severityOverrides,
      ...((patch.severityOverrides as Record<string, Severity> | undefined) ?? {}),
    },
    ignore: patch.ignore !== undefined ? Array.from(new Set([...base.ignore, ...((patch.ignore as string[] | undefined) ?? [])])) : base.ignore,
  };
  return resolveConfig(merged as Record<string, unknown>);
}

/**
 * Run a complete deterministic GHOSTCHECK scan against a filesystem directory.
 * Throws ScanCancelledError or ScanTimeoutError when the caller cancels or the
 * configured time budget is exceeded. No network access is performed.
 */
export async function runScan(options: RunScanOptions): Promise<RunScanResult> {
  const startedAt = Date.now();
  const startedIso = new Date(startedAt).toISOString();
  const scanId = options.scanId ?? `local-${startedAt.toString(36)}`;
  const steps: TransformStep[] = [];
  const progress = (stage: string, value: number): void => {
    options.onProgress?.(stage, value);
  };
  const checkCancel = (): void => {
    if (options.shouldCancel?.()) throw new ScanCancelledError();
  };

  progress("Preparing scan", 3);
  checkCancel();

  const rootDir = await detectRepositoryRoot(options.sourcePath);
  let config: GhostcheckConfig;
  if (options.useRepoConfigFile === false) {
    config = resolveConfig(options.configPatch);
  } else {
    const loaded = await loadConfigFile(rootDir);
    config = mergeConfigPatches(loaded.config, options.configPatch);
  }
  const deadline = startedAt + config.maxDurationMs;
  const checkDeadline = (): void => {
    if (Date.now() > deadline) throw new ScanTimeoutError(config.maxDurationMs);
  };

  // 1. Ingest files (walk, ignore rules, limit gates, text reads).
  const ingestStart = Date.now();
  checkDeadline();
  progress("Scanning repository files", 6);
  let repo: IngestedRepository;
  try {
    repo = await ingestRepository(rootDir, {
      config,
      onProgress: (info) => {
        if (options.shouldCancel?.()) throw new ScanCancelledError();
        progress(info.stage, info.filesFound > 0 ? 12 : 6);
      },
      shouldCancel: options.shouldCancel,
    });
  } catch (error) {
    steps.push({ name: "Repository ingestion", status: "failed", durationMs: Date.now() - ingestStart, detail: errorMessage(error) });
    throw error;
  }
  steps.push({
    name: "Repository ingestion",
    status: "completed",
    durationMs: Date.now() - ingestStart,
    detail: `${repo.files.length} files listed; ${repo.texts.size} text files read.`,
  });
  const limits: ScanLimits = repo.limits;
  checkCancel();
  checkDeadline();

  // 2. Extract instructions (needed before Git so instruction paths can be prioritized).
  const extractStart = Date.now();
  progress("Extracting instructions", 30);
  const instructionRepoFiles = repo.files
    .filter((file) => file.kind === "instruction")
    .filter((file) => repo.texts.has(file.path));
  for (const file of repo.files) {
    if (file.kind !== "instruction") continue;
    if (!repo.texts.has(file.path) && !limits.warnings.some((warning) => warning.includes(`'${file.path}'`))) {
      limits.warnings.push(`Instruction file '${file.path}' has no readable text content (skipped as binary, oversized, or unreadable).`);
    }
  }
  const instructionFilesSorted = [...instructionRepoFiles].sort((a, b) => {
    const kindA = instructionPriority(classifyInstructionFile(a.path) ?? "project_docs");
    const kindB = instructionPriority(classifyInstructionFile(b.path) ?? "project_docs");
    return kindA - kindB || a.path.localeCompare(b.path);
  });
  const snapshots: Record<string, string> = {};
  const instructionsByFile: Record<string, Instruction[]> = {};
  const instructionFiles: InstructionFileSummary[] = [];
  const instructions: Instruction[] = [];
  const ruleStatements: RuleStatement[] = [];
  let truncated = false;
  for (const file of instructionFilesSorted) {
    const content = repo.texts.get(file.path);
    if (content === undefined) continue;
    const kind = classifyInstructionFile(file.path) ?? "project_docs";
    const extracted: ExtractedFile = extractInstructionFile({ path: file.path, kind, content });
    snapshots[file.path] = content;
    instructionFiles.push(extracted.summary);
    if (instructions.length >= MAX_INSTRUCTIONS) {
      truncated = true;
      instructionsByFile[file.path] = [];
      continue;
    }
    const remaining = MAX_INSTRUCTIONS - instructions.length;
    const accepted = extracted.instructions.slice(0, remaining);
    if (accepted.length < extracted.instructions.length) truncated = true;
    instructions.push(...accepted);
    instructionsByFile[file.path] = accepted;
    const acceptedRuleIds = new Set(accepted.map((instruction) => instruction.id));
    // Rule statements carry no instruction id, so keep them only when the file was not truncated at all.
    if (accepted.length === extracted.instructions.length) {
      void acceptedRuleIds;
      ruleStatements.push(...extracted.rules);
    }
  }
  if (truncated) {
    limits.instructionsTruncated = true;
    limits.warnings.push(`Instruction extraction exceeded ${MAX_INSTRUCTIONS} items; later instructions were truncated.`);
  }
  steps.push({
    name: "Instruction extraction",
    status: "completed",
    durationMs: Date.now() - extractStart,
    detail: `${instructionFiles.length} instruction files; ${instructions.length} instructions extracted.`,
  });
  checkCancel();
  checkDeadline();

  // 3. Git history (optional; never used for uploaded archives or when disabled).
  const gitStart = Date.now();
  progress("Inspecting Git history", 44);
  let git = emptyGitHistory("Git history inspection disabled by configuration.");
  if (options.sourceType === "zip") {
    git = emptyGitHistory("Git history is not inspected for uploaded ZIP archives.");
  } else if (!config.gitHistory) {
    git = emptyGitHistory("Git history inspection disabled by configuration.");
  } else {
    const interesting: string[] = [
      ...instructionFiles.map((file) => file.path),
      ...repo.files.filter((file) => file.kind === "manifest" || file.kind === "lockfile" || file.kind === "config").map((file) => file.path),
    ];
    git = await inspectGitHistory(rootDir, interesting, 200);
  }
  steps.push({
    name: "Git history inspection",
    status: git.enabled ? "completed" : "skipped",
    durationMs: Date.now() - gitStart,
    detail: git.enabled
      ? `${git.commitsInspected} commits inspected; ${git.deletedPaths.length} deletions, ${git.renamedPaths.length} renames recorded.`
      : git.reason ?? "Git history was not available.",
  });
  checkCancel();
  checkDeadline();

  // 4. Repository facts + analysis context.
  const factsStart = Date.now();
  progress("Analyzing repository facts", 56);
  const repoName = options.repoName?.trim() || repo.rootName;
  const facts: RepoFacts = analyzeFacts(repo);
  facts.rootName = repoName;
  const ctx = makeAnalysisContext(repo, facts);
  steps.push({
    name: "Repository fact analysis",
    status: "completed",
    durationMs: Date.now() - factsStart,
    detail: `${facts.manifests.length} manifests; ${facts.dependencies.length} dependencies; ${facts.frameworks.length} frameworks; ${facts.packageManagers.length} package managers.`,
  });
  checkCancel();
  checkDeadline();

  // 5. Deterministic rule engine.
  const rulesStart = Date.now();
  progress("Running consistency checks", 68);
  const findings: Finding[] = runRuleEngine({
    repo,
    facts,
    ctx,
    instructions,
    rules: ruleStatements,
    instructionFiles,
    git,
    config,
  });
  steps.push({
    name: "Instruction consistency checks",
    status: "completed",
    durationMs: Date.now() - rulesStart,
    detail: `${findings.length} findings from deterministic rule evaluation.`,
  });
  checkCancel();
  checkDeadline();

  // 6. Repository graph.
  const graphStart = Date.now();
  progress("Building repository graph", 84);
  const graph = buildRepositoryGraph({ ctx, instructionFiles, instructions, findings });
  steps.push({
    name: "Repository graph construction",
    status: "completed",
    durationMs: Date.now() - graphStart,
    detail: `${graph.nodes.length} nodes; ${graph.edges.length} edges.`,
  });
  checkCancel();
  checkDeadline();

  // 7. Report assembly.
  const reportStart = Date.now();
  progress("Finalizing scan report", 94);
  const findingsBySeverity = emptySeverityCounts();
  for (const finding of findings) findingsBySeverity[finding.severity] += 1;
  const summary: ScanSummary = {
    filesScanned: repo.files.length,
    totalBytes: repo.files.reduce((sum, file) => sum + file.size, 0),
    instructionFiles: instructionFiles.length,
    instructions: instructions.length,
    findings: findings.length,
    findingsBySeverity,
  };
  const semantic: SemanticStatus = {
    enabled: false,
    status: "not_run",
    reason: "Optional semantic/LLM analysis is disabled in this build. Every finding comes from deterministic rules over the scanned repository snapshot.",
  };
  const gitSummary = analyzeGitSummary(git);
  steps.push({ name: "Report assembly", status: "completed", durationMs: Date.now() - reportStart });
  const finishedAt = Date.now();
  steps.push({ name: "Scan total", status: "completed", durationMs: finishedAt - startedAt });

  const report: ScanReport = {
    schemaVersion: SCHEMA_VERSION,
    scanId,
    toolVersion: TOOL_VERSION,
    repoName,
    sourceType: options.sourceType,
    generatedAt: new Date(finishedAt).toISOString(),
    durationMs: finishedAt - startedAt,
    config,
    summary,
    facts,
    instructionFiles,
    instructions,
    graph,
    findings,
    limits,
    git: gitSummary,
    semantic,
    steps,
  };
  progress("Completed", 100);
  return { report, snapshots, instructionsByFile };
}

export function buildSummaryFromFindings(
  filesScanned: number,
  totalBytes: number,
  instructionFiles: number,
  instructions: number,
  findings: Finding[],
): ScanSummary {
  const findingsBySeverity = emptySeverityCounts();
  for (const finding of findings) findingsBySeverity[finding.severity] += 1;
  return {
    filesScanned,
    totalBytes,
    instructionFiles,
    instructions,
    findings: findings.length,
    findingsBySeverity,
  };
}

/**
 * Compare two scan reports by stable finding IDs. Persisting findings carry the
 * target scan's verification state, which is the most recent review.
 */
export function compareReports(base: ScanReport, target: ScanReport): ScanComparison {
  const baseIds = new Set(base.findings.map((finding) => finding.id));
  const targetIds = new Set(target.findings.map((finding) => finding.id));
  const newFindings = target.findings.filter((finding) => !baseIds.has(finding.id));
  const resolvedFindings = base.findings.filter((finding) => !targetIds.has(finding.id));
  const persistingFindings = target.findings.filter((finding) => baseIds.has(finding.id));
  const summary = `${newFindings.length} new, ${resolvedFindings.length} resolved, ${persistingFindings.length} persisting findings between scan ${base.scanId} (${base.generatedAt}) and scan ${target.scanId} (${target.generatedAt}).`;
  return {
    baseScanId: base.scanId,
    targetScanId: target.scanId,
    baseCreatedAt: base.generatedAt,
    targetCreatedAt: target.generatedAt,
    newFindings,
    resolvedFindings,
    persistingFindings,
    counts: { new: newFindings.length, resolved: resolvedFindings.length, persisting: persistingFindings.length },
    summary,
  };
}

export function findReportById(reports: Array<{ scanId: string; report: ScanReport | null }>, scanId: string): ScanReport | null {
  for (const entry of reports) {
    if (entry.scanId === scanId) return entry.report;
  }
  return null;
}
