import type { Finding, ScanReport, Severity } from "@ghostcheck/shared";
import { RULES, RULE_IDS, getRule } from "@ghostcheck/shared";

export interface SarifMessage {
  text: string;
}

export interface SarifArtifactLocation {
  uri: string;
  uriBaseId?: string;
}

export interface SarifRegion {
  startLine: number;
  endLine: number;
  snippet?: { text: string };
}

export interface SarifReplacement {
  deletedRegion: { startLine: number; endLine: number };
  insertedContent?: { text: string };
}

export interface SarifFix {
  description: SarifMessage;
  artifactChanges: Array<{
    artifactLocation: SarifArtifactLocation;
    replacements: SarifReplacement[];
  }>;
}

export interface SarifResult {
  ruleId: string;
  ruleIndex?: number;
  level: "error" | "warning" | "note" | "none";
  kind: "fail";
  message: SarifMessage;
  locations: Array<{
    physicalLocation: {
      artifactLocation: SarifArtifactLocation;
      region: SarifRegion;
    };
  }>;
  partialFingerprints: Record<string, string>;
  fixes?: SarifFix[];
  properties: Record<string, unknown>;
}

export interface SarifRule {
  id: string;
  name: string;
  shortDescription: SarifMessage;
  fullDescription: SarifMessage;
  defaultConfiguration: { level: "error" | "warning" | "note" | "none" };
  properties: { family: string; defaultSeverity: Severity };
}

export interface SarifLog {
  $schema: string;
  version: "2.1.0";
  runs: Array<{
    tool: {
      driver: {
        name: "GHOSTCHECK";
        informationUri: string;
        version: string;
        semanticVersion: string;
        rules: SarifRule[];
      };
    };
    invocations: Array<{
      executionSuccessful: boolean;
      startTimeUtc: string;
      endTimeUtc: string;
      toolExecutionNotifications: Array<{
        level: "warning";
        message: SarifMessage;
      }>;
    }>;
    results: SarifResult[];
    properties: Record<string, unknown>;
  }>;
}

const SARIF_SCHEMA = "https://json.schemastore.org/sarif-2.1.0.json";
const TOOL_INFO_URI = "https://github.com/Parrot-tries/ghostcheck";

function severityToLevel(severity: Severity): "error" | "warning" | "note" | "none" {
  switch (severity) {
    case "CRITICAL":
      return "error";
    case "WARNING":
      return "warning";
    case "NOTICE":
      return "note";
    case "INFORMATION":
      return "none";
  }
}

/**
 * Convert a repository-relative path into a SARIF artifact URI reference.
 * Each segment is percent-encoded so spaces and reserved characters stay valid.
 */
export function sarifArtifactUri(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/").replace(/^\.\//, "");
  return normalized
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function buildRules(findings: Finding[]): { rules: SarifRule[]; indexById: Map<string, number> } {
  const referenced = new Set(findings.map((finding) => finding.ruleId));
  const ids = [...RULE_IDS.filter((id) => referenced.has(id))];
  for (const finding of findings) {
    if (!ids.includes(finding.ruleId)) ids.push(finding.ruleId);
  }
  const rules: SarifRule[] = [];
  const indexById = new Map<string, number>();
  for (const id of ids) {
    const definition = getRule(id);
    indexById.set(id, rules.length);
    rules.push({
      id,
      name: id,
      shortDescription: { text: definition?.title ?? `Finding from rule ${id}` },
      fullDescription: { text: definition?.description ?? "Custom rule reported by GHOSTCHECK." },
      defaultConfiguration: { level: severityToLevel(definition?.defaultSeverity ?? "WARNING") },
      properties: {
        family: definition?.family ?? "unknown",
        defaultSeverity: definition?.defaultSeverity ?? "WARNING",
      },
    });
  }
  return { rules, indexById };
}

function buildFix(finding: Finding): SarifFix | undefined {
  const correction = finding.suggestedCorrection;
  if (!correction.available || correction.operation === "manual") return undefined;
  const startLine = Math.max(1, correction.targetLineStart ?? finding.lineStart);
  const endLine = Math.max(startLine, correction.targetLineEnd ?? finding.lineEnd);
  const inserted = correction.operation === "delete-line" ? "" : (correction.replacementText ?? "");
  return {
    description: { text: `Apply GHOSTCHECK automatic correction: ${correction.summary}` },
    artifactChanges: [
      {
        artifactLocation: { uri: sarifArtifactUri(finding.filePath) },
        replacements: [
          {
            deletedRegion: { startLine, endLine },
            insertedContent: { text: inserted },
          },
        ],
      },
    ],
  };
}

function buildResult(finding: Finding, ruleIndex: number | undefined): SarifResult {
  const fix = buildFix(finding);
  const startLine = Math.max(1, finding.lineStart);
  const endLine = Math.max(startLine, finding.lineEnd);
  const message = [
    finding.title,
    finding.explanation,
    `Confidence: ${finding.confidence.level} — ${finding.confidence.basis}`,
    `Suggested correction: ${finding.suggestedCorrection.summary}`,
  ].join("\n");
  const result: SarifResult = {
    ruleId: finding.ruleId,
    level: severityToLevel(finding.severity),
    kind: "fail",
    message: { text: message },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri: sarifArtifactUri(finding.filePath) },
          region: {
            startLine,
            endLine,
            snippet: { text: finding.originalText },
          },
        },
      },
    ],
    partialFingerprints: {
      "ghostcheckFindingId/v1": finding.id,
    },
    properties: {
      severity: finding.severity,
      family: finding.family,
      confidenceLevel: finding.confidence.level,
      confidenceBasis: finding.confidence.basis,
      verificationStatus: finding.verificationStatus,
      suggestedCorrection: {
        available: finding.suggestedCorrection.available,
        operation: finding.suggestedCorrection.operation,
        summary: finding.suggestedCorrection.summary,
      },
    },
  };
  if (ruleIndex !== undefined) result.ruleIndex = ruleIndex;
  if (fix) result.fixes = [fix];
  return result;
}

/**
 * Lossless SARIF 2.1.0 view of a completed ScanReport. Finding IDs become
 * stable partial fingerprints, and automatic corrections become SARIF fixes.
 */
export function toSarif(report: ScanReport): SarifLog {
  const generatedMs = Date.parse(report.generatedAt);
  const endMs = Number.isFinite(generatedMs) ? generatedMs : Date.now();
  const startMs = endMs - Math.max(0, report.durationMs);
  const { rules, indexById } = buildRules(report.findings);
  return {
    $schema: SARIF_SCHEMA,
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "GHOSTCHECK",
            informationUri: TOOL_INFO_URI,
            version: report.toolVersion,
            semanticVersion: report.toolVersion,
            rules,
          },
        },
        invocations: [
          {
            executionSuccessful: true,
            startTimeUtc: new Date(startMs).toISOString(),
            endTimeUtc: new Date(endMs).toISOString(),
            toolExecutionNotifications: report.limits.warnings.map((warning) => ({
              level: "warning" as const,
              message: { text: warning },
            })),
          },
        ],
        results: report.findings.map((finding) => buildResult(finding, indexById.get(finding.ruleId))),
        properties: {
          ghostcheck: {
            scanId: report.scanId,
            repoName: report.repoName,
            schemaVersion: report.schemaVersion,
            generatedAt: report.generatedAt,
            sourceType: report.sourceType,
            summary: report.summary,
            semantic: report.semantic,
            git: report.git,
          },
        },
      },
    ],
  };
}

export const SARIF_RULE_COUNT = RULES.length;
