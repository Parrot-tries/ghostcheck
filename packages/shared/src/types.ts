export const SCHEMA_VERSION = "1.0" as const;

export type Severity = "CRITICAL" | "WARNING" | "NOTICE" | "INFORMATION";
export const SEVERITY_ORDER: readonly Severity[] = ["CRITICAL", "WARNING", "NOTICE", "INFORMATION"];

export type SourceType = "local" | "zip" | "git";
export type ScanStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type VerificationStatus = "unverified" | "accepted" | "rejected";

export type InstructionCategory =
  | "command"
  | "build"
  | "test"
  | "path"
  | "framework"
  | "package_manager"
  | "dependency"
  | "architecture"
  | "environment"
  | "convention"
  | "unclassified";

export type FileKind = "instruction" | "manifest" | "config" | "lockfile" | "source" | "test" | "docs" | "other";
export type InstructionFileKind = "agent_instructions" | "readme" | "contributing" | "project_docs";

export interface EvidenceItem {
  kind: string;
  summary: string;
  filePath?: string;
  lineStart?: number;
  lineEnd?: number;
  detail?: string;
}

export interface ConfidenceAssessment {
  level: "high" | "medium" | "low";
  basis: string;
}

export interface SuggestedCorrection {
  available: boolean;
  operation: "replace-line" | "delete-line" | "manual";
  summary: string;
  replacementText?: string;
  targetLineStart?: number;
  targetLineEnd?: number;
}

export interface Finding {
  id: string;
  ruleId: string;
  family: string;
  title: string;
  severity: Severity;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  originalText: string;
  evidence: EvidenceItem[];
  explanation: string;
  confidence: ConfidenceAssessment;
  suggestedCorrection: SuggestedCorrection;
  verificationStatus: VerificationStatus;
}

export interface Instruction {
  id: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  originalText: string;
  category: InstructionCategory;
  extractionConfidence: number;
  value: string;
  key?: string;
  data?: Record<string, string | number | boolean>;
}

export interface InstructionFileSummary {
  path: string;
  kind: InstructionFileKind;
  title: string | null;
  lines: number;
  bytes: number;
}

export interface RepositoryFile {
  path: string;
  size: number;
  kind: FileKind;
}

export interface DependencyFact {
  name: string;
  version?: string;
  ecosystem: string;
  manifest: string;
  kind: "runtime" | "development" | "peer" | "optional";
}

export interface ScriptFact {
  manifest: string;
  name: string;
  command: string;
}

export interface ManifestSummary {
  path: string;
  ecosystem: string;
  name?: string;
  packageManagerField?: string;
  dependencyCount: number;
  scripts: Record<string, string>;
}

export interface RepoFacts {
  rootName: string;
  fileCount: number;
  totalBytes: number;
  ecosystems: string[];
  languages: Array<{ name: string; files: number }>;
  packageManagers: Array<{ name: string; evidence: string[] }>;
  frameworks: Array<{ name: string; evidence: string[] }>;
  buildTools: Array<{ name: string; evidence: string[] }>;
  manifests: ManifestSummary[];
  configFiles: string[];
  lockfiles: string[];
  sourceDirs: Array<{ path: string; files: number }>;
  envRequirements: Array<{ name: string; version?: string; evidence: string }>;
  dependencies: DependencyFact[];
  scripts: ScriptFact[];
  topLevelEntries: string[];
}

export interface GraphNode {
  id: string;
  type:
    | "instruction_file"
    | "directory"
    | "source_file"
    | "config_file"
    | "manifest"
    | "dependency"
    | "framework"
    | "build_tool"
    | "command"
    | "documented_path"
    | "package_manager";
  label: string;
  path?: string;
  missing?: boolean;
  group?: string;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: "references" | "declares" | "uses" | "documents" | "runs" | "mentions" | "located_in" | "locks";
  label?: string;
}

export interface RepositoryGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GitSummary {
  enabled: boolean;
  reason?: string;
  commitsInspected: number;
  deletedPathCount: number;
  renamedPathCount: number;
  headCommit?: string;
  headSubject?: string;
}

export interface ScanLimits {
  maxFiles: number;
  maxTotalBytes: number;
  maxFileBytes: number;
  maxDurationMs: number;
  instructionsTruncated: boolean;
  textFilesSkipped: number;
  symlinksSkipped: number;
  warnings: string[];
}

export interface TransformStep {
  name: string;
  status: "completed" | "skipped" | "failed" | "not_run";
  durationMs: number;
  detail?: string;
}

export interface SemanticStatus {
  enabled: false;
  status: "not_run";
  reason: string;
}

export interface ScanSummary {
  filesScanned: number;
  totalBytes: number;
  instructionFiles: number;
  instructions: number;
  findings: number;
  findingsBySeverity: Record<Severity, number>;
}

export interface ScanReport {
  schemaVersion: string;
  scanId: string;
  toolVersion: string;
  repoName: string;
  sourceType: SourceType;
  generatedAt: string;
  durationMs: number;
  config: GhostcheckConfig;
  summary: ScanSummary;
  facts: RepoFacts;
  instructionFiles: InstructionFileSummary[];
  instructions: Instruction[];
  graph: RepositoryGraph;
  findings: Finding[];
  limits: ScanLimits;
  git: GitSummary;
  semantic: SemanticStatus;
  steps: TransformStep[];
}

export interface GhostcheckConfig {
  disabledRules: string[];
  severityOverrides: Record<string, Severity>;
  ignore: string[];
  maxFiles: number;
  maxTotalBytes: number;
  maxFileBytes: number;
  maxDurationMs: number;
  gitHistory: boolean;
}

export interface ScanRecord {
  id: string;
  repoId: string;
  repoName: string;
  sourceType: SourceType;
  sourceUri: string | null;
  status: ScanStatus;
  progress: number;
  stage: string | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  cancelRequested: boolean;
  summary: ScanSummary | null;
}

export interface ReviewAction {
  id: number;
  findingId: string;
  scanId: string;
  action: "accepted" | "rejected" | "reset";
  note: string | null;
  createdAt: string;
}

export interface ScanComparison {
  baseScanId: string;
  targetScanId: string;
  baseCreatedAt: string;
  targetCreatedAt: string;
  newFindings: Finding[];
  resolvedFindings: Finding[];
  persistingFindings: Finding[];
  counts: { new: number; resolved: number; persisting: number };
  summary: string;
}

export interface RepoRecord {
  id: string;
  name: string;
  sourceType: SourceType;
  sourceUri: string | null;
  createdAt: string;
  lastScanAt: string | null;
  scanCount: number;
}
