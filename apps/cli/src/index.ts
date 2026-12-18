import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Finding, GhostcheckConfig, ScanReport, Severity } from "@ghostcheck/shared";
import { SCHEMA_VERSION, SEVERITY_ORDER, getRule } from "@ghostcheck/shared";
import {
  GhostcheckStore,
  ScanCancelledError,
  ScanTimeoutError,
  detectRepositoryRoot,
  errorMessage,
  loadConfigFile,
  resolveConfig,
} from "@ghostcheck/core";
import { TOOL_VERSION, compareReports, runScan, toSarif } from "@ghostcheck/analyzer";

const EXIT_OK = 0;
const EXIT_ERROR = 1;
const EXIT_FINDINGS = 2;
const EXIT_USAGE = 64;
const EXIT_CANCELLED = 130;

const HELP = `ghostcheck ${TOOL_VERSION} — repository intelligence for AI-agent instructions

Usage:
  ghostcheck scan <path> [options]            Scan a repository directory
  ghostcheck compare <base.json> <target.json> [--json]
  ghostcheck sarif <report.json> [--out <file>]
  ghostcheck cleanup --db <file> --keep <n> [--dry-run] [--repo <repoId>] [--json]
  ghostcheck explain <report.json> <findingId> [--json]
  ghostcheck config [path] [--config <file>] [--json]
  ghostcheck version

Scan options:
  --json                Print the complete ScanReport JSON to stdout
  --out <file>          Write the complete ScanReport JSON to a file
  --config <file>       Merge a .ghostcheck.json-style configuration file
  --no-repo-config      Ignore .ghostcheck.json inside the repository root
  --db <file>           Persist the completed scan in a SQLite database
  --zip                 Treat the directory as an extracted archive (no Git)
  --fail-on <level>     Exit 2 when findings at or above this severity exist
                        (critical | warning | notice | information; default: never)
  --quiet               Suppress progress and step output
  --no-progress         Suppress the live progress line
  --no-git              Disable Git history inspection for this scan
  --max-files <n>       Override limit on repository files
  --max-duration-ms <n> Override scan time budget
  --no-color            Disable ANSI colors
  --help                Show this help
`;

interface Output {
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
  isTTY: boolean;
}

class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

function colorEnabled(noColorFlag: boolean, jsonMode: boolean): boolean {
  if (noColorFlag || jsonMode) return false;
  if (process.env.NO_COLOR) return false;
  return Boolean(process.stdout.isTTY);
}

function makePainter(enabled: boolean): (code: string, text: string) => string {
  return (code, text) => (enabled ? `\x1b[${code}m${text}\x1b[0m` : text);
}

function severityColor(severity: Severity): string {
  switch (severity) {
    case "CRITICAL":
      return "31;1";
    case "WARNING":
      return "33;1";
    case "NOTICE":
      return "36";
    default:
      return "90";
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function severityAtOrAbove(severity: Severity, threshold: Severity): boolean {
  return SEVERITY_ORDER.indexOf(severity) <= SEVERITY_ORDER.indexOf(threshold);
}

function parseSeverityFlag(raw: string | undefined): Severity | "never" {
  if (!raw) return "never";
  const upper = raw.toUpperCase();
  if (upper === "NEVER") return "never";
  if ((SEVERITY_ORDER as readonly string[]).includes(upper)) return upper as Severity;
  throw new UsageError(`Invalid --fail-on value '${raw}'. Expected critical, warning, notice, information, or never.`);
}

function printReport(paint: (code: string, text: string) => string, report: ScanReport, showSteps: boolean): void {
  const w = process.stdout;
  w.write(`${paint("1", `GHOSTCHECK scan report — ${report.repoName}`)}\n`);
  w.write(`Scan ${report.scanId} · schema ${report.schemaVersion} · tool ${report.toolVersion}\n`);
  w.write(`Generated ${report.generatedAt} · completed in ${report.durationMs} ms\n`);
  w.write(
    `Repository: ${report.summary.filesScanned} files (${formatBytes(report.summary.totalBytes)}) · ${report.facts.manifests.length} manifest(s) · ${report.facts.lockfiles.length} lockfile(s) · ${report.summary.instructionFiles} instruction file(s) · ${report.summary.instructions} instruction(s) extracted\n`,
  );
  const sev = report.summary.findingsBySeverity;
  w.write(`Findings: ${report.summary.findings} (${SEVERITY_ORDER.map((s) => `${sev[s]} ${s.toLowerCase()}`).join(", ")})\n`);
  w.write(
    `Git history: ${report.git.enabled ? `inspected ${report.git.commitsInspected} commit(s), ${report.git.deletedPathCount} deletion(s), ${report.git.renamedPathCount} rename(s)` : `not inspected — ${report.git.reason ?? "unavailable"}`}\n`,
  );
  w.write(`Semantic analysis: not run — ${report.semantic.reason}\n`);
  if (report.limits.warnings.length > 0) {
    w.write(`\nLimits and warnings (${report.limits.warnings.length}):\n`);
    for (const warning of report.limits.warnings.slice(0, 20)) w.write(`  - ${warning}\n`);
    if (report.limits.warnings.length > 20) w.write(`  … ${report.limits.warnings.length - 20} more\n`);
  }
  if (showSteps && report.steps.length > 0) {
    w.write(`\nPipeline steps:\n`);
    for (const step of report.steps) {
      w.write(`  ${step.status.padEnd(9)} ${String(step.durationMs).padStart(6)} ms  ${step.name}${step.detail ? ` — ${step.detail}` : ""}\n`);
    }
  }
  if (report.findings.length === 0) {
    w.write(`\nNo findings. The scanned instructions are consistent with repository evidence under the enabled deterministic rules.\n`);
    return;
  }
  w.write(`\nFindings\n`);
  for (const finding of report.findings) {
    w.write(`\n${paint(severityColor(finding.severity), `[${finding.severity}]`)} ${finding.title} (${finding.ruleId})\n`);
    w.write(
      `  ${finding.filePath}:${finding.lineStart}${finding.lineEnd !== finding.lineStart ? `-${finding.lineEnd}` : ""} · ${finding.id} · confidence ${finding.confidence.level}\n`,
    );
    w.write(`  ${finding.explanation}\n`);
    for (const item of finding.evidence.slice(0, 4)) {
      const location = item.filePath ? ` (${item.filePath}${item.lineStart ? `:${item.lineStart}` : ""})` : "";
      w.write(`  evidence [${item.kind}]${location}: ${item.summary}\n`);
    }
    w.write(`  suggested correction: ${finding.suggestedCorrection.summary}\n`);
  }
}

function printFindingDetail(finding: Finding): void {
  const w = process.stdout;
  w.write(`ID: ${finding.id}\nRule: ${finding.ruleId} (${finding.family})\nSeverity: ${finding.severity}\n`);
  w.write(`Location: ${finding.filePath}:${finding.lineStart}${finding.lineEnd !== finding.lineStart ? `-${finding.lineEnd}` : ""}\n`);
  w.write(`Confidence: ${finding.confidence.level} — ${finding.confidence.basis}\n`);
  w.write(`Verification: ${finding.verificationStatus}\n`);
  w.write(`\nDocumented text:\n  ${finding.originalText.split("\n").join("\n  ")}\n`);
  w.write(`\nExplanation:\n  ${finding.explanation}\n`);
  w.write(`\nEvidence:\n`);
  for (const item of finding.evidence) {
    const location = item.filePath ? ` at ${item.filePath}${item.lineStart ? `:${item.lineStart}` : ""}` : "";
    w.write(`  - [${item.kind}]${location}: ${item.summary}\n`);
    if (item.detail) w.write(`      ${item.detail}\n`);
  }
  w.write(`\nSuggested correction (${finding.suggestedCorrection.operation}):\n  ${finding.suggestedCorrection.summary}\n`);
  if (finding.suggestedCorrection.replacementText) {
    w.write(`  Replacement text:\n    ${finding.suggestedCorrection.replacementText.split("\n").join("\n    ")}\n`);
  }
  const rule = getRule(finding.ruleId);
  if (rule) w.write(`\nRule description: ${rule.description}\n`);
}

async function readReportFile(path: string): Promise<ScanReport> {
  const full = resolve(process.cwd(), path);
  let raw: string;
  try {
    raw = await readFile(full, "utf8");
  } catch (error) {
    throw new Error(`Unable to read report '${full}': ${errorMessage(error)}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Report '${full}' is not valid JSON: ${errorMessage(error)}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(`Report '${full}' is not a GHOSTCHECK scan report object.`);
  const candidate = data as Partial<ScanReport>;
  if (typeof candidate.scanId !== "string" || !Array.isArray(candidate.findings) || typeof candidate.repoName !== "string") {
    throw new Error(`Report '${full}' is missing required GHOSTCHECK scan report fields (scanId, repoName, findings).`);
  }
  return candidate as ScanReport;
}

async function persistScanReport(
  dbPath: string,
  report: ScanReport,
  snapshots: Record<string, string>,
  sourceDir: string,
  sourceType: "local" | "zip",
): Promise<void> {
  const store = new GhostcheckStore(dbPath);
  try {
    const repo = store.ensureRepo(report.repoName, sourceType, sourceType === "local" ? sourceDir : null);
    store.createScan({ id: report.scanId, repoId: repo.id, sourceType, sourceUri: repo.sourceUri, status: "running", stage: "CLI scan" });
    store.saveScanReport(report, snapshots);
  } finally {
    store.close();
  }
}

async function commandScan(args: string[], noColor: boolean): Promise<number> {
  const parsed = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: "boolean", default: false },
      out: { type: "string" },
      config: { type: "string" },
      "no-repo-config": { type: "boolean", default: false },
      db: { type: "string" },
      quiet: { type: "boolean", default: false },
      "no-progress": { type: "boolean", default: false },
      "no-git": { type: "boolean", default: false },
      "max-files": { type: "string" },
      "max-duration-ms": { type: "string" },
      "fail-on": { type: "string" },
      zip: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (parsed.values.help) {
    process.stdout.write(HELP);
    return EXIT_OK;
  }
  const positional = parsed.positionals;
  if (positional.length !== 1) throw new UsageError("Usage: ghostcheck scan <path> [options]");
  const target = resolve(process.cwd(), positional[0]!);
  const failOn = parseSeverityFlag(parsed.values["fail-on"]);
  const jsonMode = parsed.values.json;
  const quiet = parsed.values.quiet || jsonMode;
  const progressEnabled = !quiet && !parsed.values["no-progress"];
  const paint = makePainter(colorEnabled(noColor, jsonMode));

  let configPatch: Record<string, unknown> | undefined;
  if (parsed.values.config) {
    const configPath = resolve(process.cwd(), parsed.values.config);
    let raw: string;
    try {
      raw = await readFile(configPath, "utf8");
    } catch (error) {
      throw new Error(`Unable to read config file '${configPath}': ${errorMessage(error)}`);
    }
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch (error) {
      throw new Error(`Config file '${configPath}' is not valid JSON: ${errorMessage(error)}`);
    }
    configPatch = resolveConfig(data as Record<string, unknown>) as unknown as Record<string, unknown>;
  }
  const maxFilesRaw = parsed.values["max-files"];
  const maxDurationRaw = parsed.values["max-duration-ms"];
  if (maxFilesRaw !== undefined || maxDurationRaw !== undefined || parsed.values["no-git"]) {
    const patch: Record<string, unknown> = { ...(configPatch ?? {}) };
    if (maxFilesRaw !== undefined) {
      const value = Number(maxFilesRaw);
      if (!Number.isFinite(value)) throw new UsageError("--max-files must be a number");
      patch.maxFiles = value;
    }
    if (maxDurationRaw !== undefined) {
      const value = Number(maxDurationRaw);
      if (!Number.isFinite(value)) throw new UsageError("--max-duration-ms must be a number");
      patch.maxDurationMs = value;
    }
    if (parsed.values["no-git"]) patch.gitHistory = false;
    configPatch = patch;
  }

  const abort = new AbortController();
  const onSigint = (): void => abort.abort();
  process.once("SIGINT", onSigint);
  let lastLineLength = 0;
  try {
    const result = await runScan({
      sourcePath: target,
      sourceType: parsed.values.zip ? "zip" : "local",
      sourceUri: parsed.values.zip ? null : target,
      configPatch,
      useRepoConfigFile: !parsed.values["no-repo-config"],
      shouldCancel: () => abort.signal.aborted,
      onProgress: (stage, value) => {
        if (!progressEnabled) return;
        const line = `${paint("90", "→")} ${stage.padEnd(32)} ${String(Math.round(value)).padStart(3)}%`;
        process.stderr.write("\r" + line.padEnd(lastLineLength));
        lastLineLength = line.length;
      },
    });
    if (progressEnabled) process.stderr.write("\n");
    const { report } = result;

    if (parsed.values.out) {
      const outPath = resolve(process.cwd(), parsed.values.out);
      await writeFile(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
    }
    if (parsed.values.db) {
      const dbPath = resolve(process.cwd(), parsed.values.db);
      await persistScanReport(dbPath, report, result.snapshots, target, parsed.values.zip ? "zip" : "local");
    }
    if (jsonMode) {
      process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    } else {
      printReport(paint, report, !quiet);
      if (parsed.values.out) process.stdout.write(`\nJSON report written to: ${resolve(process.cwd(), parsed.values.out)}\n`);
    }
    if (failOn !== "never" && report.findings.some((finding) => severityAtOrAbove(finding.severity, failOn))) {
      return EXIT_FINDINGS;
    }
    return EXIT_OK;
  } finally {
    process.removeListener("SIGINT", onSigint);
  }
}

async function commandCompare(args: string[], noColor: boolean): Promise<number> {
  const parsed = parseArgs({
    args,
    allowPositionals: true,
    options: { json: { type: "boolean", default: false }, help: { type: "boolean", default: false } },
  });
  if (parsed.values.help) {
    process.stdout.write(HELP);
    return EXIT_OK;
  }
  if (parsed.positionals.length !== 2) throw new UsageError("Usage: ghostcheck compare <base.json> <target.json> [--json]");
  const base = await readReportFile(parsed.positionals[0]!);
  const target = await readReportFile(parsed.positionals[1]!);
  const comparison = compareReports(base, target);
  if (parsed.values.json) {
    process.stdout.write(JSON.stringify(comparison, null, 2) + "\n");
    return EXIT_OK;
  }
  const paint = makePainter(colorEnabled(noColor, false));
  process.stdout.write(`${paint("1", "GHOSTCHECK scan comparison")}\n`);
  process.stdout.write(`Base:   ${base.scanId} — ${base.repoName} (${base.generatedAt})\nTarget: ${target.scanId} — ${target.repoName} (${target.generatedAt})\n`);
  process.stdout.write(`${comparison.summary}\n`);
  const section = (title: string, findings: Finding[]): void => {
    process.stdout.write(`\n${title} (${findings.length})\n`);
    if (findings.length === 0) {
      process.stdout.write("  none\n");
      return;
    }
    for (const finding of findings) {
      process.stdout.write(
        `  ${paint(severityColor(finding.severity), `[${finding.severity}]`)} ${finding.ruleId} · ${finding.id} · ${finding.filePath}:${finding.lineStart}\n    ${finding.title}\n`,
      );
    }
  };
  section("New findings", comparison.newFindings);
  section("Resolved findings", comparison.resolvedFindings);
  section("Persisting findings", comparison.persistingFindings);
  return EXIT_OK;
}

async function commandSarif(args: string[]): Promise<number> {
  const parsed = parseArgs({
    args,
    allowPositionals: true,
    options: { out: { type: "string" }, help: { type: "boolean", default: false } },
  });
  if (parsed.values.help) {
    process.stdout.write(HELP);
    return EXIT_OK;
  }
  if (parsed.positionals.length !== 1) throw new UsageError("Usage: ghostcheck sarif <report.json> [--out <file>]");
  const report = await readReportFile(parsed.positionals[0]!);
  const body = JSON.stringify(toSarif(report), null, 2) + "\n";
  if (parsed.values.out) {
    const outPath = resolve(process.cwd(), parsed.values.out);
    await writeFile(outPath, body, "utf8");
    process.stdout.write(`SARIF report written to: ${outPath}\n`);
    return EXIT_OK;
  }
  process.stdout.write(body);
  return EXIT_OK;
}

async function commandCleanup(args: string[]): Promise<number> {
  const parsed = parseArgs({
    args,
    allowPositionals: false,
    options: {
      db: { type: "string" },
      keep: { type: "string" },
      repo: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (parsed.values.help) {
    process.stdout.write(HELP);
    return EXIT_OK;
  }
  if (!parsed.values.db) throw new UsageError("Usage: ghostcheck cleanup --db <file> --keep <n> [--dry-run] [--repo <repoId>] [--json]");
  if (parsed.values.keep === undefined) throw new UsageError("--keep <n> is required for cleanup.");
  if (!/^\d+$/.test(parsed.values.keep)) throw new UsageError("--keep must be a non-negative integer.");
  const keep = Number(parsed.values.keep);
  if (!Number.isSafeInteger(keep) || keep > 1_000_000) throw new UsageError("--keep must be an integer between 0 and 1000000.");
  const dbPath = resolve(process.cwd(), parsed.values.db);
  if (!existsSync(dbPath)) throw new Error(`Database '${dbPath}' does not exist.`);
  const store = new GhostcheckStore(dbPath);
  let selected;
  try {
    selected = store.pruneScans({ keep, dryRun: parsed.values["dry-run"], repoId: parsed.values.repo });
  } finally {
    store.close();
  }
  const dryRun = parsed.values["dry-run"];
  const payload = {
    db: dbPath,
    keepPerRepo: keep,
    dryRun,
    deletedCount: dryRun ? 0 : selected.length,
    matchedCount: selected.length,
    scans: selected.map((scan) => ({
      id: scan.id,
      repoId: scan.repoId,
      repoName: scan.repoName,
      status: scan.status,
      sourceType: scan.sourceType,
      createdAt: scan.createdAt,
      completedAt: scan.completedAt,
    })),
  };
  if (parsed.values.json) {
    process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
    return EXIT_OK;
  }
  const verb = dryRun ? "Would remove" : "Removed";
  process.stdout.write(`GHOSTCHECK scan cleanup — keep ${keep} terminal scan(s) per repository${parsed.values.repo ? ` (repo ${parsed.values.repo})` : ""}\n`);
  process.stdout.write(`Database: ${dbPath}\n${verb} ${selected.length} scan(s)${dryRun ? " (dry run; nothing deleted)" : ""}.\n`);
  for (const scan of selected.slice(0, 50)) {
    process.stdout.write(`  - ${scan.id}  ${scan.repoName}  [${scan.status}]  ${scan.createdAt}\n`);
  }
  if (selected.length > 50) process.stdout.write(`  ... ${selected.length - 50} more\n`);
  return EXIT_OK;
}

async function commandExplain(args: string[], noColor: boolean): Promise<number> {
  const parsed = parseArgs({
    args,
    allowPositionals: true,
    options: { json: { type: "boolean", default: false }, help: { type: "boolean", default: false } },
  });
  if (parsed.values.help) {
    process.stdout.write(HELP);
    return EXIT_OK;
  }
  if (parsed.positionals.length !== 2) throw new UsageError("Usage: ghostcheck explain <report.json> <findingId>");
  const report = await readReportFile(parsed.positionals[0]!);
  const finding = report.findings.find((item) => item.id === parsed.positionals[1]);
  if (!finding) {
    process.stderr.write(
      `Finding '${parsed.positionals[1]}' was not found in report ${report.scanId}. Known IDs: ${report.findings.map((item) => item.id).join(", ") || "(none)"}\n`,
    );
    return EXIT_ERROR;
  }
  if (parsed.values.json) {
    process.stdout.write(JSON.stringify(finding, null, 2) + "\n");
    return EXIT_OK;
  }
  const paint = makePainter(colorEnabled(noColor, false));
  process.stdout.write(`${paint("1", `Finding ${finding.id}`)}\n`);
  printFindingDetail(finding);
  return EXIT_OK;
}

async function commandConfig(args: string[], noColor: boolean, jsonMode: boolean): Promise<number> {
  const parsed = parseArgs({
    args,
    allowPositionals: true,
    options: { json: { type: "boolean", default: false }, config: { type: "string" }, help: { type: "boolean", default: false } },
  });
  if (parsed.values.help) {
    process.stdout.write(HELP);
    return EXIT_OK;
  }
  const cwd = resolve(process.cwd(), parsed.positionals[0] ?? ".");
  let rootDir: string;
  try {
    rootDir = await detectRepositoryRoot(cwd);
  } catch (error) {
    throw new Error(`Unable to resolve repository root at '${cwd}': ${errorMessage(error)}`);
  }
  const loaded = await loadConfigFile(rootDir, parsed.values.config);
  const payload = { root: rootDir, source: loaded.path, config: loaded.config satisfies GhostcheckConfig };
  if (parsed.values.json || jsonMode) {
    process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
    return EXIT_OK;
  }
  const paint = makePainter(colorEnabled(noColor, false));
  process.stdout.write(`${paint("1", "GHOSTCHECK resolved configuration")}\n`);
  process.stdout.write(`Repository root: ${rootDir}\nConfig file: ${loaded.path ?? "(none — defaults in effect)"}\n`);
  process.stdout.write(JSON.stringify(loaded.config, null, 2) + "\n");
  return EXIT_OK;
}

export async function runCli(argv: string[]): Promise<number> {
  const noColor = argv.includes("--no-color");
  const filtered = argv.filter((arg) => arg !== "--no-color");
  const command = filtered[0];
  try {
    const rest = filtered.slice(1);
    switch (command) {
      case undefined:
      case "help":
      case "--help":
      case "-h":
        process.stdout.write(HELP);
        return EXIT_OK;
      case "scan":
        return await commandScan(rest, noColor);
      case "compare":
        return await commandCompare(rest, noColor);
      case "sarif":
        return await commandSarif(rest);
      case "cleanup":
        return await commandCleanup(rest);
      case "explain":
        return await commandExplain(rest, noColor);
      case "config":
        return await commandConfig(rest, noColor, false);
      case "version":
      case "--version":
      case "-v":
        process.stdout.write(
          JSON.stringify({ name: "ghostcheck", version: TOOL_VERSION, schemaVersion: SCHEMA_VERSION, node: process.version }, null, 2) + "\n",
        );
        return EXIT_OK;
      default:
        process.stderr.write(`Unknown command '${command}'.\n\n${HELP}`);
        return EXIT_USAGE;
    }
  } catch (error) {
    if (error instanceof ScanCancelledError) {
      process.stderr.write("Scan cancelled. No report was produced.\n");
      return EXIT_CANCELLED;
    }
    if (error instanceof ScanTimeoutError) {
      process.stderr.write(`Scan failed: ${error.message}\n`);
      return EXIT_ERROR;
    }
    if (error instanceof UsageError) {
      process.stderr.write(`${error.message}\n`);
      return EXIT_USAGE;
    }
    process.stderr.write(`Error: ${errorMessage(error)}\n`);
    return EXIT_ERROR;
  }
}

const invokedDirectly = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  const normalized = entry.replace(/\\/g, "/");
  return normalized.endsWith("/apps/cli/dist/index.js") || normalized.endsWith("/apps/cli/src/index.ts");
})();

if (invokedDirectly) {
  void runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
