import type {
  EvidenceItem,
  Finding,
  GhostcheckConfig,
  Instruction,
  InstructionFileSummary,
  RepoFacts,
  Severity,
  SuggestedCorrection,
} from "@ghostcheck/shared";
import { getRule, SEVERITY_ORDER } from "@ghostcheck/shared";
import {
  basename,
  dirname,
  isConfigFile,
  normalizeInstructionText,
  shortHash,
  toPosix,
} from "@ghostcheck/core";
import type { GitHistory, IngestedRepository } from "@ghostcheck/core";
import {
  DIRECT_TOOLS,
  KNOWN_SHELL_TOOLS,
  canonicalPackageManager,
  findFrameworkById,
  findFrameworkByInlineToken,
} from "./catalog.js";
import { normalizeForDuplicate } from "./extract.js";
import { normalizeDepName, type AnalysisContext } from "./facts.js";
import type { RuleStatement } from "./rules-parse.js";

export interface RuleEngineInput {
  repo: IngestedRepository;
  facts: RepoFacts;
  ctx: AnalysisContext;
  instructions: Instruction[];
  rules: RuleStatement[];
  instructionFiles: InstructionFileSummary[];
  git: GitHistory;
  config: GhostcheckConfig;
}

interface FindingDraft {
  ruleId: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  originalText: string;
  identity: string;
  evidence: EvidenceItem[];
  explanation: string;
  confidence: { level: "high" | "medium" | "low"; basis: string };
  suggestedCorrection: SuggestedCorrection;
}

const JS_PM_GROUP = ["npm", "yarn", "pnpm", "bun"];
const PY_PM_GROUP = ["pip", "poetry", "uv"];
const GLOBAL_JS_SKIP = new Set([
  "init",
  "create",
  "publish",
  "pack",
  "audit",
  "outdated",
  "why",
  "info",
  "view",
  "list",
  "ls",
  "ll",
  "la",
  "search",
  "help",
  "version",
  "login",
  "logout",
  "adduser",
  "owner",
  "access",
  "token",
  "team",
  "org",
  "hook",
  "profile",
  "cache",
  "config",
  "set",
  "get",
  "explain",
  "doctor",
  "fund",
  "repo",
  "bugs",
  "docs",
  "home",
  "dlx",
  "global",
  "exec",
  "x",
  "bin",
  "root",
  "prefix",
  "plugin",
  "plugins",
  "licenses",
  "license",
  "constraints",
  "npm",
  "node",
  "link",
  "unlink",
  "patch",
  "patch-commit",
  "rebuild",
  "dedupe",
  "prune",
  "upgrade-interactive",
  "workspaces",
  "import",
  "export",
  "import",
  "patch-commit",
  "self-update",
  "telemetry",
  "why",
]);
const VALUE_FLAGS = new Set([
  "-w",
  "--workspace",
  "-C",
  "--dir",
  "--filter",
  "-F",
  "--cwd",
  "--prefix",
  "--registry",
  "--userconfig",
  "--loglevel",
  "--cache",
  "--tag",
  "--access",
  "--otp",
  "--script-shell",
  "--location",
  "--store-dir",
  "--modules-dir",
  "-p",
  "--package",
  "--package-lock",
]);

function manual(summary: string): SuggestedCorrection {
  return { available: false, operation: "manual", summary };
}

function dataString(instruction: Instruction, key: string): string | undefined {
  const value = instruction.data?.[key];
  return typeof value === "string" ? value : undefined;
}

function dataBool(instruction: Instruction, key: string): boolean {
  return instruction.data?.[key] === true;
}

function evidenceFromInstruction(instruction: Instruction, summary?: string): EvidenceItem {
  return {
    kind: "instruction",
    summary: summary ?? `Instruction extracted from ${instruction.filePath}:${instruction.lineStart} (${instruction.category}).`,
    filePath: instruction.filePath,
    lineStart: instruction.lineStart,
    lineEnd: instruction.lineEnd,
    detail: instruction.originalText.slice(0, 400),
  };
}

function fileListSummary(facts: RepoFacts): string {
  const manifests = facts.manifests.map((m) => m.path);
  const shown = manifests.slice(0, 5).join(", ");
  const more = manifests.length > 5 ? `, plus ${manifests.length - 5} more` : "";
  const lockfiles = facts.lockfiles.slice(0, 4).join(", ");
  return `Inspected ${facts.fileCount} files; manifests: ${shown || "(none)"}${manifests.length > 5 ? more : ""}; lockfiles: ${lockfiles || "(none)"}.`;
}

function repoScanEvidence(facts: RepoFacts): EvidenceItem {
  return { kind: "repository-scan", summary: fileListSummary(facts) };
}

// ------------------------------------------------------------------ path helpers

function posixNormalize(input: string): string {
  const out: string[] = [];
  for (const segment of toPosix(input).split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (out.length === 0) return "..";
      out.pop();
      continue;
    }
    out.push(segment);
  }
  return out.join("/");
}

function globToRegExp(glob: string): RegExp {
  let source = "^";
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i] ?? "";
    if (ch === "*") {
      if (glob[i + 1] === "*") {
        if (glob[i + 2] === "/") {
          source += "(?:.*/)?";
          i += 2;
        } else {
          source += ".*";
          i += 1;
        }
      } else {
        source += "[^/]*";
      }
    } else if (ch === "?") {
      source += "[^/]";
    } else {
      source += /[.+^${}()|[\]\\]/.test(ch) ? "\\" + ch : ch;
    }
  }
  return new RegExp(source + "$");
}

interface PathCandidate {
  /** Normalized path relative to repository root, without trailing slash. */
  path: string;
  /** True when the original token ended with a directory separator. */
  directoryOnly: boolean;
  glob: boolean;
}

function buildPathCandidates(token: string, instructionPath: string): { candidates: PathCandidate[]; outside: boolean } {
  const raw = toPosix(token.trim());
  const directoryOnly = raw.endsWith("/");
  const glob = raw.includes("*") || raw.includes("?");
  const explicitRelative = raw.startsWith("./") || raw.startsWith("../");
  const candidates: PathCandidate[] = [];
  if (explicitRelative) {
    const base = dirname(instructionPath);
    const joined = posixNormalize((base ? base + "/" : "") + raw);
    if (joined === ".." || joined.startsWith("../")) return { candidates: [], outside: true };
    if (joined) candidates.push({ path: joined, directoryOnly, glob });
    return { candidates, outside: false };
  }
  const rootPath = posixNormalize(raw);
  if (rootPath && rootPath !== ".") candidates.push({ path: rootPath, directoryOnly, glob });
  const instructionDir = dirname(instructionPath);
  if (instructionDir) {
    const relative = posixNormalize(instructionDir + "/" + raw);
    if (relative && !relative.startsWith("..") && relative !== rootPath) {
      candidates.push({ path: relative, directoryOnly, glob });
    }
  }
  return { candidates, outside: false };
}

interface PathLookup {
  files: Set<string>;
  allPaths: string[];
}

function candidateExists(candidate: PathCandidate, lookup: PathLookup): boolean {
  if (candidate.glob) {
    const regex = globToRegExp(candidate.path + (candidate.directoryOnly ? "/**" : ""));
    if (candidate.directoryOnly) {
      // A glob directory like "src/*/" exists when any file path matches "<glob>/...".
      const dirRegex = globToRegExp(candidate.path);
      return lookup.allPaths.some((path) => {
        const parts = path.split("/");
        for (let index = 1; index < parts.length; index += 1) {
          if (dirRegex.test(parts.slice(0, index).join("/"))) return true;
        }
        return false;
      });
    }
    return lookup.allPaths.some((path) => regex.test(path) || regex.test(basename(path)));
  }
  if (candidate.directoryOnly) {
    return lookup.allPaths.some((path) => path.startsWith(candidate.path + "/"));
  }
  if (lookup.files.has(candidate.path)) return true;
  return lookup.allPaths.some((path) => path.startsWith(candidate.path + "/"));
}

function isConfigLikePath(token: string): boolean {
  const normalized = toPosix(token);
  const base = basename(normalized);
  if (isConfigFile(normalized)) return true;
  if (/^\.env(\.|$)/i.test(base)) return true;
  if (/^dockerfile(\..+)?$/i.test(base)) return true;
  return /\.(ini|cfg|conf|env|properties|toml|ya?ml|jsonc?|xml)$/i.test(base);
}

// ------------------------------------------------------------------ command parsing

function splitCommand(command: string): { first: string; args: string[] } {
  const text = command.trim().replace(/^\$\s+/, "").replace(/^>\s+/, "");
  const tokens = text.split(/\s+/).filter(Boolean).map((token) => token.replace(/^["']|["']$/g, ""));
  if (tokens[0] === "sudo" && tokens.length > 1) tokens.shift();
  while (tokens.length > 1 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[0] ?? "")) tokens.shift();
  let first = (tokens.shift() ?? "").replace(/^["']|["']$/g, "");
  first = first.replace(/^\.\//, "").replace(/\.(exe|cmd|bat)$/i, "").toLowerCase();
  let args = tokens;
  if (first === "docker-compose") {
    first = "docker";
    args = ["compose", ...tokens];
  }
  if (first === "mvnw") first = "mvn";
  if (first === "gradlew") first = "gradle";
  return { first, args };
}

function positionals(args: string[]): string[] {
  const result: string[] = [];
  let skipNext = false;
  for (const token of args) {
    if (skipNext) {
      skipNext = false;
      continue;
    }
    if (token.startsWith("-")) {
      if (VALUE_FLAGS.has(token)) skipNext = true;
      continue;
    }
    result.push(token);
  }
  return result;
}

function hasGlobalFlag(args: string[]): boolean {
  return args.includes("-g") || args.includes("--global");
}

const PY_PIP_INSPECTION = new Set([
  "list",
  "show",
  "freeze",
  "check",
  "config",
  "cache",
  "debug",
  "help",
  "search",
  "index",
  "inspect",
  "hash",
  "completion",
]);
const UV_GLOBAL_SUBCOMMANDS = new Set(["tool", "python", "self", "cache", "help", "version", "auth", "generate-shell-completion"]);
const POETRY_PROJECT_SUBCOMMANDS = new Set([
  "install",
  "add",
  "remove",
  "update",
  "lock",
  "export",
  "run",
  "shell",
  "build",
  "publish",
  "init",
  "new",
  "check",
  "sync",
]);

function isProjectPackageManagerCommand(first: string, args: string[]): boolean {
  if (first === "npx" || first === "bunx") return false;
  if (hasGlobalFlag(args)) return false;
  const pos = positionals(args);
  const sub = pos[0];
  if (!sub) return false;
  if (JS_PM_GROUP.includes(first)) {
    if (sub === "exec" || sub === "x") return false;
    return !GLOBAL_JS_SKIP.has(sub.toLowerCase());
  }
  if (first === "pip" || first === "pip3") return !PY_PIP_INSPECTION.has(sub.toLowerCase());
  if (first === "poetry") return POETRY_PROJECT_SUBCOMMANDS.has(sub.toLowerCase());
  if (first === "uv") {
    if (UV_GLOBAL_SUBCOMMANDS.has(sub.toLowerCase())) return false;
    return true;
  }
  return false;
}

const PM_FIRST_WORDS: Record<string, string> = {
  npm: "npm",
  pnpm: "pnpm",
  yarn: "yarn",
  bun: "bun",
  pip: "pip",
  pip3: "pip",
  poetry: "poetry",
  uv: "uv",
  cargo: "cargo",
  bundler: "bundler",
  bundle: "bundler",
  composer: "composer",
  maven: "maven",
  mvnd: "maven",
  gradle: "gradle",
};

// ------------------------------------------------------------------ engine

export function runRuleEngine(input: RuleEngineInput): Finding[] {
  const { repo, facts, ctx, instructions, rules, instructionFiles, git, config } = input;
  const drafts: FindingDraft[] = [];
  const lookup: PathLookup = {
    files: new Set(repo.files.map((file) => file.path)),
    allPaths: repo.files.map((file) => file.path),
  };
  const fileKinds = new Map(instructionFiles.map((file) => [file.path, file.kind]));
  const filePriority = (path: string): number => {
    switch (fileKinds.get(path)) {
      case "agent_instructions":
        return 0;
      case "contributing":
        return 1;
      case "readme":
        return 2;
      case "project_docs":
        return 3;
      default:
        return 4;
    }
  };
  const commitSubject = new Map<string, string>();
  for (const change of git.changes) commitSubject.set(change.commit, change.subject);

  // ---------------------------------------------------------------- path rules
  const deletedPathSet = new Set(git.deletedPaths);
  const renameByOldPath = new Map<string, { to: string; from: string; commit: string; timestamp: number }>();
  for (const rename of git.renamedPaths) {
    if (!renameByOldPath.has(rename.from)) renameByOldPath.set(rename.from, rename);
  }

  for (const instruction of instructions) {
    if (instruction.category !== "path") continue;
    const token = instruction.value.trim();
    const { candidates, outside } = buildPathCandidates(token, instruction.filePath);
    if (outside || candidates.length === 0) continue;
    if (candidates.some((candidate) => candidateExists(candidate, lookup))) continue;

    let removedEvidence: { rename?: { from: string; to: string }; commit: string; timestamp: number; subject: string; path: string } | null = null;
    if (git.enabled) {
      for (const candidate of candidates) {
        if (candidate.glob) continue;
        const p = candidate.path;
        const isDir = candidate.directoryOnly;
        for (const rename of git.renamedPaths) {
          const matches = isDir ? rename.from === p || rename.from.startsWith(p + "/") : rename.from === p;
          if (matches) {
            removedEvidence = { rename: { from: rename.from, to: rename.to }, commit: rename.commit, timestamp: rename.timestamp, subject: commitSubject.get(rename.commit) ?? "", path: rename.from };
            break;
          }
        }
        if (removedEvidence) break;
        const deletedMatch = git.deletedPaths.find((deleted) => (isDir ? deleted === p || deleted.startsWith(p + "/") : deleted === p));
        if (deletedMatch) {
          const change = git.changes.find((item) => item.status === "D" && item.path === deletedMatch);
          removedEvidence = {
            commit: change?.commit ?? "",
            timestamp: change?.timestamp ?? 0,
            subject: change?.subject ?? commitSubject.get(change?.commit ?? "") ?? "",
            path: deletedMatch,
          };
          break;
        }
      }
    }
    void deletedPathSet;

    if (removedEvidence) {
      const committedAt = removedEvidence.timestamp > 0 ? new Date(removedEvidence.timestamp * 1000).toISOString() : "unknown time";
      const shortCommit = (removedEvidence.commit || "unknown").slice(0, 10);
      let suggestion = manual(
        removedEvidence.rename
          ? `Update the instruction to reference the renamed path '${removedEvidence.rename.to}'.`
          : `Remove or update the instruction; '${token}' no longer exists in the repository.`,
      );
      if (removedEvidence.rename) {
        const oldPath = removedEvidence.rename.from;
        const newPath = removedEvidence.rename.to;
        if (oldPath && newPath && instruction.originalText.includes(oldPath)) {
          const replaced = instruction.originalText.split(oldPath).join(newPath);
          if (replaced !== instruction.originalText) {
            suggestion = {
              available: true,
              operation: "replace-line",
              summary: `Rewrite '${oldPath}' to '${newPath}' on line ${instruction.lineStart}.`,
              replacementText: replaced,
              targetLineStart: instruction.lineStart,
              targetLineEnd: instruction.lineEnd,
            };
          }
        }
      }
      const renameSuffix = removedEvidence.rename ? ` It was renamed to '${removedEvidence.rename.to}' in ${removedEvidence.commit.slice(0, 10)}.` : "";
      drafts.push({
        ruleId: "removed-component",
        filePath: instruction.filePath,
        lineStart: instruction.lineStart,
        lineEnd: instruction.lineEnd,
        originalText: instruction.originalText,
        identity: `path:${posixNormalize(token)}`,
        evidence: [
          evidenceFromInstruction(instruction, `Documented path '${token}' is missing from the current snapshot.`),
          {
            kind: "git-history",
            summary: removedEvidence.rename
              ? `Git history: '${removedEvidence.rename.from}' was renamed to '${removedEvidence.rename.to}' in commit ${shortCommit} (${committedAt})${removedEvidence.subject ? ` — ${removedEvidence.subject}` : ""}.`
              : `Git history: '${removedEvidence.path}' was deleted in commit ${shortCommit} (${committedAt})${removedEvidence.subject ? ` — ${removedEvidence.subject}` : ""}.`,
            detail: removedEvidence.subject,
          },
          repoScanEvidence(facts),
        ],
        explanation: `The instruction references '${token}', which is absent from the scanned repository. Git history shows ${removedEvidence.path} was removed in commit ${shortCommit} (${committedAt}).${renameSuffix} Update the instruction or restore the component.`,
        confidence: { level: "high", basis: "Missing path was matched against deletion/rename records in the local Git log." },
        suggestedCorrection: suggestion,
      });
      continue;
    }

    const configish = isConfigLikePath(token);
    drafts.push({
      ruleId: configish ? "missing-config" : "path-missing",
      filePath: instruction.filePath,
      lineStart: instruction.lineStart,
      lineEnd: instruction.lineEnd,
      originalText: instruction.originalText,
      identity: `path:${posixNormalize(token)}`,
      evidence: [
        evidenceFromInstruction(instruction, `Documented path '${token}' was checked against the repository snapshot.`),
        repoScanEvidence(facts),
      ],
      explanation: configish
        ? `The instruction points at configuration file '${token}', but no matching file or directory exists in the scanned repository${git.enabled ? " and Git history contains no deletion or rename record for it" : " (Git history was not available for this source)"}.`
        : `The instruction references path '${token}', but no matching file, directory, or glob result exists in the scanned repository${git.enabled ? " and Git history contains no deletion or rename record for it" : " (Git history was not available for this source)"}.`,
      confidence: { level: "high", basis: "Path candidates were compared against the full deterministic file listing." },
      suggestedCorrection: manual(`Update or remove the reference to '${token}', or add the missing component.`),
    });
  }

  // ------------------------------------------------------- package manager rule
  const repoPms = facts.packageManagers;
  const repoPmNames = new Set(repoPms.map((pm) => pm.name));
  const pmDocUsage = new Map<string, { first: Instruction; kind: "requirement" | "command"; label: string }>();

  const considerPm = (instruction: Instruction, docPm: string, kind: "requirement" | "command", label: string): void => {
    const group = JS_PM_GROUP.includes(docPm) ? JS_PM_GROUP : PY_PM_GROUP.includes(docPm) ? PY_PM_GROUP : null;
    if (!group) return;
    if (pmDocUsage.has(instruction.id)) return;
    const competing = group.filter((pm) => repoPmNames.has(pm));
    if (competing.length === 0) return;
    if (competing.includes(docPm)) return;
    void considerPm;
    pmDocUsage.set(instruction.id, { first: instruction, kind, label });
  };

  for (const instruction of instructions) {
    if (instruction.category === "package_manager") {
      if (dataBool(instruction, "negated")) continue;
      const docPm = canonicalPackageManager(dataString(instruction, "key") ?? instruction.value);
      considerPm(instruction, docPm, "requirement", "");
    } else if (instruction.category === "command" || instruction.category === "build" || instruction.category === "test") {
      const { first, args } = splitCommand(instruction.value);
      const docPm = canonicalPackageManager(PM_FIRST_WORDS[first] ?? first);
      if (!JS_PM_GROUP.includes(docPm) && !PY_PM_GROUP.includes(docPm)) continue;
      if (first === "cargo" && args[0] === "install") continue;
      if (!isProjectPackageManagerCommand(first, args)) continue;
      considerPm(instruction, docPm, "command", instruction.value);
    }
  }

  for (const usage of pmDocUsage.values()) {
    const instruction = usage.first;
    const { first, args } = splitCommand(instruction.value);
    const docPm = instruction.category === "package_manager" ? canonicalPackageManager(dataString(instruction, "key") ?? instruction.value) : canonicalPackageManager(PM_FIRST_WORDS[first] ?? first);
    const group = JS_PM_GROUP.includes(docPm) ? JS_PM_GROUP : PY_PM_GROUP;
    const competing = group.filter((pm) => repoPmNames.has(pm));
    const totalEvidence = competing.flatMap((pm) => (repoPms.find((entry) => entry.name === pm)?.evidence ?? []).map((evidence) => ({ pm, evidence })));
    let strong = false;
    const pmEvidenceItems: EvidenceItem[] = [];
    for (const item of totalEvidence.slice(0, 6)) {
      const isLock = /(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock|poetry\.lock|uv\.lock|Pipfile\.lock)$/i.test(item.evidence.split("#")[0] ?? "");
      const isPmField = item.evidence.includes("#packageManager");
      if (isLock || isPmField) strong = true;
      pmEvidenceItems.push({
        kind: isLock ? "lockfile" : "manifest",
        filePath: item.evidence.split("#")[0],
        summary: `Repository evidence for ${item.pm}: ${item.evidence}`,
      });
    }
    const viaCommand = usage.kind === "command";
    const docSummary = viaCommand
      ? `Command '${instruction.value}' invokes package manager '${docPm}'.`
      : `Instruction prescribes package manager '${docPm}'.`;
    // JavaScript package managers share the same top-level CLI shape for common
    // subcommands, so swapping the manager token on the line is a safe automatic edit.
    const targetPm = competing[0];
    const safeSwapArgs = new Set(["run", "test", "start", "install", "exec", "build", "lint", "dev"]);
    let suggestion = manual(`Replace '${docPm}' with '${targetPm}' in the instruction, or update the repository's lockfile and package-manager metadata if the migration is intentional.`);
    if (
      targetPm &&
      JS_PM_GROUP.includes(docPm) &&
      JS_PM_GROUP.includes(targetPm) &&
      instruction.lineStart === instruction.lineEnd &&
      (!viaCommand || safeSwapArgs.has(args[0] ?? ""))
    ) {
      const swapped = instruction.originalText.replace(new RegExp(`(?<![\\w-])${docPm}(?![\\w-])`, "g"), targetPm);
      if (swapped !== instruction.originalText) {
        suggestion = {
          available: true,
          operation: "replace-line",
          summary: `Swap package manager '${docPm}' for '${targetPm}' on line ${instruction.lineStart}; alternative: migrate the repository metadata if '${docPm}' is intentional.`,
          replacementText: swapped,
          targetLineStart: instruction.lineStart,
          targetLineEnd: instruction.lineEnd,
        };
      }
    }
    drafts.push({
      ruleId: "package-manager-mismatch",
      filePath: instruction.filePath,
      lineStart: instruction.lineStart,
      lineEnd: instruction.lineEnd,
      originalText: instruction.originalText,
      identity: viaCommand ? `pm-cmd:${normalizeInstructionText(instruction.value)}` : `pm-req:${docPm}`,
      evidence: [evidenceFromInstruction(instruction, docSummary), ...pmEvidenceItems, repoScanEvidence(facts)],
      explanation: `${docSummary} However, repository evidence points to ${competing.join(" and ")} instead (${totalEvidence
        .slice(0, 4)
        .map((item) => item.evidence)
        .join("; ")}). Use ${competing[0]} consistently in the instructions or migrate the repository's package-manager metadata.${viaCommand ? ` Parsed command arguments: ${args.slice(0, 3).join(" ") || "(none)"}.` : ""}`,
      confidence: strong
        ? { level: "high", basis: "Lockfile or package.json#packageManager metadata establishes the repository package manager." }
        : { level: "medium", basis: "Package-manager evidence comes from manifest inference rather than a lockfile." },
      suggestedCorrection: suggestion,
    });
  }

  // ---------------------------------------------------------- framework rule
  const frameworkIds = new Set(facts.frameworks.map((framework) => framework.name));
  for (const instruction of instructions) {
    if (instruction.category !== "framework") continue;
    const key = dataString(instruction, "key") ?? findFrameworkByInlineToken(instruction.value)?.id;
    if (!key) continue;
    const definition = findFrameworkById(key);
    if (!definition) continue;
    if (frameworkIds.has(key)) continue;
    if (facts.fileCount === 0) continue;
    const via = dataString(instruction, "via") ?? "prose";
    const detected = facts.frameworks.map((framework) => findFrameworkById(framework.name)?.label ?? framework.name);
    drafts.push({
      ruleId: "framework-mismatch",
      filePath: instruction.filePath,
      lineStart: instruction.lineStart,
      lineEnd: instruction.lineEnd,
      originalText: instruction.originalText,
      identity: `framework:${key}`,
      evidence: [
        evidenceFromInstruction(instruction, `Documented framework '${definition.label}'.`),
        repoScanEvidence(facts),
        {
          kind: "repository-scan",
          summary: `Detected frameworks: ${detected.length > 0 ? detected.join(", ") : "(none)"}. Dependencies parsed: ${facts.dependencies.length}.`,
        },
      ],
      explanation: `The instruction requires or mentions ${definition.label}, but no ${definition.label} dependency (${definition.deps.join(", ")}), matching configuration file, or source marker was found in the scanned repository. Detected frameworks: ${detected.length > 0 ? detected.join(", ") : "none"}.`,
      confidence:
        via === "inline-code"
          ? { level: "high", basis: "Framework was extracted from an explicit inline-code token." }
          : { level: "medium", basis: "Framework was mentioned in prose; the mention may describe a comparison or aspiration rather than a project requirement." },
      suggestedCorrection: manual(`Remove the ${definition.label} reference if the project no longer uses it, or add the dependency/configuration if the instruction is correct.`),
    });
  }

  // ----------------------------------------------------------- command rules
  const jsManifests = facts.manifests.filter((manifest) => manifest.ecosystem === "javascript");
  const directToolByName = new Map<string, (typeof DIRECT_TOOLS)[number]>();
  for (const tool of DIRECT_TOOLS) {
    for (const commandName of tool.commandNames) {
      if (!directToolByName.has(commandName)) directToolByName.set(commandName, tool);
    }
  }

  const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const directToolEvidence = (toolName: string): string[] => {
    const evidence: string[] = [];
    const matches = DIRECT_TOOLS.filter((tool) => tool.name === toolName || tool.commandNames.includes(toolName));
    for (const tool of matches) {
      for (const dep of tool.deps) {
        const match = facts.dependencies.find((item) => normalizeDepName(item.name, item.ecosystem) === dep);
        if (match) {
          evidence.push(`dependency '${dep}' in ${match.manifest}`);
          break;
        }
      }
      for (const pattern of tool.configPatterns) {
        const found = ctx.pathMatches(pattern);
        if (found) evidence.push(`config file '${found}'`);
      }
      if (tool.configContent) {
        for (const marker of tool.configContent) {
          if (ctx.configContent(marker.fileName, marker.includes)) {
            evidence.push(`configuration section '${marker.includes}'`);
            break;
          }
        }
      }
      if (evidence.length === 0) {
        for (const script of facts.scripts) {
          if (new RegExp(`(^|[\\s&|;])${escapeRegex(toolName)}(\\s|$)`).test(script.command)) {
            evidence.push(`script '${script.name}' in ${script.manifest} runs '${toolName}'`);
            break;
          }
        }
      }
    }
    if (evidence.length === 0 && toolName === "uvicorn" && facts.dependencies.some((item) => normalizeDepName(item.name, item.ecosystem) === "fastapi")) {
      const match = facts.dependencies.find((item) => normalizeDepName(item.name, item.ecosystem) === "fastapi");
      if (match) evidence.push(`dependency 'fastapi' in ${match.manifest} (standard extra commonly supplies uvicorn)`);
    }
    return Array.from(new Set(evidence)).slice(0, 4);
  };

  const addCommandMismatch = (
    instruction: Instruction,
    command: string,
    identity: string,
    explanation: string,
    confidence: { level: "high" | "medium" | "low"; basis: string },
    correction: string,
    extraEvidence: EvidenceItem[] = [],
  ): void => {
    drafts.push({
      ruleId: "command-tooling-mismatch",
      filePath: instruction.filePath,
      lineStart: instruction.lineStart,
      lineEnd: instruction.lineEnd,
      originalText: instruction.originalText,
      identity: `cmd:${identity}`,
      evidence: [evidenceFromInstruction(instruction, `Documented command: ${command}`), ...extraEvidence, repoScanEvidence(facts)],
      explanation,
      confidence,
      suggestedCorrection: manual(correction),
    });
  };

  const checkDirectTool = (toolName: string, command: string, instruction: Instruction): void => {
    const tool = directToolByName.get(toolName);
    if (!tool) return;
    const evidence = directToolEvidence(tool.name);
    if (evidence.length > 0) return;
    addCommandMismatch(
      instruction,
      command,
      `tool:${toolName}`,
      `Command "${command}" invokes '${toolName}', but no supporting evidence was found: none of ${tool.deps.length > 0 ? tool.deps.map((dep) => `'${dep}'`).join(", ") + " is" : "the expected package is"} declared in parsed manifests, no matching configuration file or configuration section exists, and no package.json script runs it.`,
      { level: "medium", basis: "Dependency tables, configuration paths, and script commands were parsed deterministically; a globally installed binary cannot be observed." },
      `Install and declare the tooling for '${toolName}' (${tool.deps.join(", ") || "configure it"}), or update the documented command.`,
      [{ kind: "repository-scan", summary: `Manifests: ${facts.manifests.map((m) => m.path).join(", ") || "(none)"}; dependencies parsed: ${facts.dependencies.length}.` }],
    );
  };

  const checkJsScript = (scriptName: string, command: string, instruction: Instruction): void => {
    if (jsManifests.length === 0) {
      addCommandMismatch(
        instruction,
        command,
        `script:${scriptName}`,
        `Command "${command}" runs JavaScript script "${scriptName}", but the repository contains no package.json manifest to define it.`,
        { level: "medium", basis: "No JavaScript manifest was found in the scanned file listing." },
        `Add a package.json with a "${scriptName}" script, or update the documented command.`,
      );
      return;
    }
    const defined = jsManifests.some((manifest) => Object.prototype.hasOwnProperty.call(manifest.scripts, scriptName));
    if (defined) return;
    const scriptLists = jsManifests.slice(0, 3).map((manifest) => {
      const names = Object.keys(manifest.scripts);
      return `${manifest.path}: ${names.length > 0 ? names.join(", ") : "(no scripts)"}`;
    });
    addCommandMismatch(
      instruction,
      command,
      `script:${scriptName}`,
      `Command "${command}" requires a package.json script named "${scriptName}", but none of the ${jsManifests.length} JavaScript manifest(s) defines it. Parsed scripts — ${scriptLists.join("; ")}.`,
      { level: "high", basis: "package.json script tables were parsed directly from the repository." },
      `Add a "${scriptName}" script to package.json or update the instruction to an existing script.`,
      jsManifests.slice(0, 3).map((manifest) => ({
        kind: "manifest",
        filePath: manifest.path,
        summary: `Scripts declared in ${manifest.path}: ${Object.keys(manifest.scripts).join(", ") || "(none)"}`,
      })),
    );
  };

  const checkFilesRequirement = (
    instruction: Instruction,
    command: string,
    identity: string,
    requirementLabel: string,
    patterns: Array<{ test: (path: string) => boolean; label: string }>,
    correction: string,
  ): void => {
    const matches = repo.files.filter((file) => patterns.some((pattern) => pattern.test(file.path)));
    if (matches.length > 0) return;
    addCommandMismatch(
      instruction,
      command,
      identity,
      `Command "${command}" requires ${requirementLabel}, but none of the repository's files match the expected layout (${patterns.map((pattern) => pattern.label).join(" or ")}).`,
      { level: "medium", basis: "Tooling detection is based on manifest/config file names in the scanned snapshot." },
      correction,
    );
  };

  const baseNameIs = (...names: string[]) => (path: string): boolean => names.includes(basename(path).toLowerCase());
  const baseNameMatches = (regex: RegExp) => (path: string): boolean => regex.test(basename(path));
  const pathMatchesRegex = (regex: RegExp) => (path: string): boolean => regex.test(path);

  const REQUIRED_DEP_TOOLS: Record<string, string> = {
    tsx: "tsx",
    "ts-node": "ts-node",
    nodemon: "nodemon",
    concurrently: "concurrently",
    "cross-env": "cross-env",
    "drizzle-kit": "drizzle-kit",
  };

  for (const instruction of instructions) {
    if (instruction.category !== "command" && instruction.category !== "build" && instruction.category !== "test") continue;
    const command = instruction.value;
    const { first, args } = splitCommand(command);

    if ((first === "python" || first === "python3" || first === "py") && args[0] === "-m" && args[1]) {
      const module = args[1].toLowerCase();
      if (module === "pip") continue;
      if (directToolByName.has(module)) checkDirectTool(module, command, instruction);
      continue;
    }
    if (first === "npx" || first === "bunx") {
      const pos = positionals(args);
      const target = pos[0]?.toLowerCase();
      if (target && directToolByName.has(target)) checkDirectTool(target, command, instruction);
      continue;
    }
    if (JS_PM_GROUP.includes(first)) {
      const pos = positionals(args).map((token) => token);
      const sub = pos[0];
      if (sub) {
        if (first === "bun" && sub === "test") continue;
        const subLower = sub.toLowerCase();
        let scriptName: string | null = null;
        if (subLower === "run" || subLower === "run-script") {
          scriptName = pos[1] ?? null;
        } else if (first === "npm") {
          if (subLower === "test" || subLower === "t") scriptName = "test";
          else if (subLower === "start") scriptName = "start";
        } else if (!GLOBAL_JS_SKIP.has(subLower) && !KNOWN_SHELL_TOOLS.has(subLower)) {
          scriptName = sub;
          if (scriptName.startsWith(".") || scriptName.includes("/") || scriptName.includes("=")) scriptName = null;
        }
        if (scriptName) checkJsScript(scriptName, command, instruction);
      }
      continue;
    }
    if (first === "pip" || first === "pip3" || first === "poetry" || first === "uv") continue;

    if (REQUIRED_DEP_TOOLS[first]) {
      const dep = REQUIRED_DEP_TOOLS[first] ?? first;
      const matched = facts.dependencies.find((item) => normalizeDepName(item.name, item.ecosystem) === dep);
      if (!matched) {
        addCommandMismatch(
          instruction,
          command,
          `depcmd:${first}`,
          `Command "${command}" runs '${first}', but '${dep}' is not declared in any parsed manifest (${facts.manifests.map((m) => m.path).join(", ") || "none found"}).`,
          { level: "medium", basis: "Command runner was matched to a package dependency that is absent from parsed manifests." },
          `Add '${dep}' to the project's development dependencies, or update the documented command.`,
        );
      }
      continue;
    }
    if (directToolByName.has(first)) {
      checkDirectTool(first, command, instruction);
      continue;
    }

    const pos = positionals(args);
    const sub = pos[0]?.toLowerCase() ?? "";

    if (first === "cargo") {
      if (sub === "install" || sub === "") continue;
      checkFilesRequirement(instruction, command, "file:cargo", "a Rust project manifest", [{ test: baseNameIs("cargo.toml", "cargo.lock"), label: "Cargo.toml" }], "Initialize the Cargo manifest or remove the Cargo command from the instructions.");
    } else if (first === "go" || first === "gofmt") {
      if (first === "go" && (sub === "env" || sub === "version" || sub === "help" || (sub === "install" && args.some((arg) => arg.includes("@"))))) continue;
      checkFilesRequirement(instruction, command, "file:go", "a Go module manifest", [{ test: baseNameIs("go.mod"), label: "go.mod" }], "Add go.mod to the repository or update the documented Go command.");
    } else if (first === "dotnet") {
      if (sub === "tool" || sub === "new" || sub === "workload" || sub === "" || sub === "--version") continue;
      checkFilesRequirement(instruction, command, "file:dotnet", "a .NET project or solution file", [{ test: baseNameMatches(/\.(csproj|fsproj|sln)$/i), label: "*.csproj, *.fsproj, or *.sln" }], "Add the .NET project/solution file or update the documented command.");
    } else if (first === "bundle" || first === "bundler") {
      checkFilesRequirement(instruction, command, "file:bundler", "a Bundler Gemfile", [{ test: baseNameIs("gemfile"), label: "Gemfile" }], "Add a Gemfile or remove the Bundler command from the instructions.");
      void sub;
    } else if (first === "rake" || first === "rspec" || first === "rubocop") {
      checkFilesRequirement(instruction, command, `file:${first}`, `Ruby project setup for '${first}'`, [{ test: baseNameIs("gemfile", "rakefile"), label: "Gemfile or Rakefile" }], `Add the Ruby project manifest/config for '${first}' or update the documented command.`);
    } else if (first === "composer") {
      if (sub === "global" || sub === "" || hasGlobalFlag(args)) continue;
      checkFilesRequirement(instruction, command, "file:composer", "a Composer manifest", [{ test: baseNameIs("composer.json"), label: "composer.json" }], "Add composer.json or remove the Composer command from the instructions.");
    } else if (first === "php") {
      if (sub === "artisan") {
        checkFilesRequirement(instruction, command, "file:artisan", "a Laravel artisan entry point", [{ test: baseNameIs("artisan"), label: "artisan" }], "Add the Laravel entry point or update the documented command.");
      }
    } else if (first === "mvn") {
      if (sub === "") continue;
      checkFilesRequirement(instruction, command, "file:mvn", "a Maven project manifest", [{ test: baseNameIs("pom.xml"), label: "pom.xml" }], "Add pom.xml or remove the Maven command from the instructions.");
    } else if (first === "gradle") {
      if (sub === "") continue;
      checkFilesRequirement(instruction, command, "file:gradle", "a Gradle build script", [{ test: baseNameIs("build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts"), label: "build.gradle(.kts)" }], "Add build.gradle(.kts) or remove the Gradle command from the instructions.");
    } else if (first === "cmake") {
      const flagValue = args.find((arg) => !arg.startsWith("-"));
      void flagValue;
      checkFilesRequirement(instruction, command, "file:cmake", "a CMake project", [{ test: baseNameIs("cmakelists.txt"), label: "CMakeLists.txt" }], "Add CMakeLists.txt or remove the CMake command from the instructions.");
    } else if (first === "make") {
      const makePaths = repo.files.filter((file) => baseNameIs("makefile", "gnumakefile")(file.path));
      if (makePaths.length === 0) {
        addCommandMismatch(instruction, command, "file:make", `Command "${command}" invokes make, but the repository contains no Makefile.`, { level: "medium", basis: "No Makefile, makefile, or GNUmakefile exists at any scanned path." }, "Add a Makefile or replace the documented make command.");
        continue;
      }
      const targets = pos[0];
      if (targets && !targets.includes("=")) {
        const parsedManifests = new Set(makePaths.filter((file) => repo.texts.has(file.path)).map((file) => file.path));
        if (parsedManifests.size > 0) {
          const definedTargets = facts.scripts.filter((script) => parsedManifests.has(script.manifest)).map((script) => script.name);
          const targetName = targets.replace(/:.*$/, "");
          if (!definedTargets.includes(targetName)) {
            addCommandMismatch(
              instruction,
              command,
              `make:${targetName}`,
              `Command "${command}" invokes make target "${targetName}", but the parsed Makefile defines only: ${definedTargets.length > 0 ? definedTargets.join(", ") : "(no targets)"}.`,
              { level: "high", basis: "Makefile target lines were parsed directly from the snapshot." },
              `Add the "${targetName}" target to the Makefile or update the documented command.`,
              makePaths.slice(0, 2).map((file) => ({ kind: "manifest", filePath: file.path, summary: `Makefile targets: ${definedTargets.join(", ") || "(none)"}` })),
            );
          }
        }
      }
    } else if (first === "docker") {
      const dockerSub = sub;
      if (dockerSub === "compose") {
        checkFilesRequirement(
          instruction,
          command,
          "file:docker-compose",
          "a Docker Compose file",
          [
            { test: baseNameIs("compose.yml", "compose.yaml", "docker-compose.yml", "docker-compose.yaml"), label: "compose.yml or docker-compose.yml" },
            { test: baseNameMatches(/^(docker-)?compose\.[^/]+\.ya?ml$/i), label: "compose.<name>.yml" },
          ],
          "Add a Compose file or update the documented Docker Compose command.",
        );
      } else if (dockerSub === "build" || (dockerSub === "buildx" && pos[1]?.toLowerCase() === "build")) {
        checkFilesRequirement(instruction, command, "file:docker", "a Dockerfile", [{ test: baseNameMatches(/^dockerfile(\..+)?$/i), label: "Dockerfile" }], "Add a Dockerfile or update the documented docker build command.");
      }
    }
  }

  // ----------------------------------------------------------- duplicate rule
  const duplicateGroups = new Map<string, Instruction[]>();
  for (const instruction of instructions) {
    const category = instruction.category;
    const eligible =
      category === "command" ||
      category === "build" ||
      category === "test" ||
      category === "path" ||
      (category === "convention" && dataString(instruction, "via") === "rule");
    if (!eligible) continue;
    const normalized = normalizeForDuplicate(category, instruction.value, instruction.key);
    if (normalized.length === 0) continue;
    const key = `${category}|${normalized}`;
    const list = duplicateGroups.get(key) ?? [];
    list.push(instruction);
    duplicateGroups.set(key, list);
  }
  for (const [key, group] of duplicateGroups) {
    const distinctFiles = new Set(group.map((instruction) => instruction.filePath));
    if (distinctFiles.size < 2) continue;
    const sorted = [...group].sort(
      (a, b) =>
        filePriority(a.filePath) - filePriority(b.filePath) ||
        a.filePath.localeCompare(b.filePath) ||
        a.lineStart - b.lineStart ||
        a.id.localeCompare(b.id),
    );
    const anchor = sorted[0];
    if (!anchor) continue;
    const [category, normalized] = key.split("|") as [string, string];
    const locations = sorted.slice(0, 7).map((instruction) => `${instruction.filePath}:${instruction.lineStart}`);
    drafts.push({
      ruleId: "duplicate-instruction",
      filePath: anchor.filePath,
      lineStart: anchor.lineStart,
      lineEnd: anchor.lineEnd,
      originalText: anchor.originalText,
      identity: `dup:${category}:${normalized}`,
      evidence: [
        evidenceFromInstruction(anchor, `Primary occurrence of duplicated ${category} instruction.`),
        ...sorted.slice(1, 7).map((instruction) => ({
          kind: "duplicate-occurrence",
          summary: `Also appears in ${instruction.filePath}:${instruction.lineStart} — ${instruction.originalText.slice(0, 140)}`,
          filePath: instruction.filePath,
          lineStart: instruction.lineStart,
          lineEnd: instruction.lineEnd,
        })),
      ],
      explanation: `The same ${category} instruction appears ${sorted.length} times across ${distinctFiles.size} instruction files (${Array.from(distinctFiles).join(", ")}). Locations: ${locations.join("; ")}${sorted.length > 7 ? "; …" : ""}. Consolidate repeated instructions into a single canonical location (for example AGENTS.md).`,
      confidence:
        category === "convention"
          ? { level: "medium", basis: "Normalized requirement strings matched after case and punctuation folding." }
          : { level: "high", basis: "Normalized instruction strings matched exactly after whitespace and punctuation folding." },
      suggestedCorrection: manual(`Keep the instruction in one canonical file and replace the duplicate occurrence at ${anchor.filePath}:${anchor.lineStart} with a reference to it.`),
    });
  }

  // ------------------------------------------------------ contradiction rule
  const statementGroups = new Map<string, RuleStatement[]>();
  for (const statement of rules) {
    const key = `${statement.domain}|${statement.object}|${statement.polarity}`;
    const list = statementGroups.get(key) ?? [];
    list.push(statement);
    statementGroups.set(key, list);
  }
  const uniqueStatements = Array.from(statementGroups.values()).map((group) => {
    const sorted = [...group].sort(
      (a, b) => filePriority(a.filePath) - filePriority(b.filePath) || a.filePath.localeCompare(b.filePath) || a.lineStart - b.lineStart,
    );
    return { key: `${sorted[0]?.domain}|${sorted[0]?.object}|${sorted[0]?.polarity}`, all: sorted, representative: sorted[0] as RuleStatement };
  });
  uniqueStatements.sort((a, b) => a.key.localeCompare(b.key));

  const conflicts = (a: RuleStatement, b: RuleStatement): boolean => {
    if (a.domain !== b.domain) return false;
    if (a.filePath === b.filePath && a.lineStart === b.lineStart) return false;
    if (a.object === b.object) return a.polarity !== b.polarity;
    if (a.polarity !== "positive" || b.polarity !== "positive") return false;
    return true;
  };

  for (let i = 0; i < uniqueStatements.length; i += 1) {
    for (let j = i + 1; j < uniqueStatements.length; j += 1) {
      const left = uniqueStatements[i];
      const right = uniqueStatements[j];
      if (!left || !right) continue;
      if (!conflicts(left.representative, right.representative)) continue;
      const anchorList = right.all;
      const anchored = [...anchorList].sort(
        (a, b) =>
          filePriority(b.filePath) - filePriority(a.filePath) ||
          b.filePath.localeCompare(a.filePath) ||
          b.lineStart - a.lineStart,
      )[0] ?? right.representative;
      const domain = anchored.domain;
      const leftDesc = `${left.representative.polarity === "negative" ? "avoid " : ""}${left.representative.object}`;
      const rightDesc = `${right.representative.polarity === "negative" ? "avoid " : ""}${right.representative.object}`;
      const evidenceItems: EvidenceItem[] = [...left.all.slice(0, 4), ...right.all.slice(0, 4)].map((statement) => ({
        kind: "contradictory-directive",
        filePath: statement.filePath,
        lineStart: statement.lineStart,
        lineEnd: statement.lineEnd,
        summary: `${statement.filePath}:${statement.lineStart} requires ${statement.domain} → ${statement.polarity === "negative" ? "not " : ""}${statement.object} — "${statement.originalText.slice(0, 160)}"`,
      }));
      const topics: Record<string, string> = {
        "package-manager": "package manager",
        indentation: "indentation style",
        quotes: "quote style",
        semicolons: "semicolon style",
        "module-system": "module system",
      };
      drafts.push({
        ruleId: "contradictory-requirement",
        filePath: anchored.filePath,
        lineStart: anchored.lineStart,
        lineEnd: anchored.lineEnd,
        originalText: anchored.originalText,
        identity: `contra:${domain}:${[left.key, right.key].sort().join("+")}`,
        evidence: evidenceItems,
        explanation: `Two instructions disagree about the ${topics[domain] ?? domain}: one requires ${leftDesc} (${left.all
          .slice(0, 3)
          .map((s) => `${s.filePath}:${s.lineStart}`)
          .join(", ")}) while another requires ${rightDesc} (${right.all
          .slice(0, 3)
          .map((s) => `${s.filePath}:${s.lineStart}`)
          .join(", ")}). Automated agents cannot satisfy both; remove or reconcile one directive.`,
        confidence: { level: "high", basis: "Both directives were parsed from explicit requirement statements in instruction files." },
        suggestedCorrection: manual(`Reconcile the conflicting ${topics[domain] ?? domain} directives (${leftDesc} vs ${rightDesc}) so every instruction file states the same requirement.`),
      });
    }
  }

  // ------------------------------------------------------ outdated docs rule
  if (git.enabled && git.commitsInspected > 0) {
    const watched = repo.files.filter((file) => {
      if (file.kind !== "manifest" && file.kind !== "lockfile" && file.kind !== "config") return false;
      return !/^\.env/i.test(basename(file.path)) && !/example/i.test(basename(file.path));
    });
    for (const instructionFile of instructionFiles) {
      const last = git.lastCommitByPath[instructionFile.path];
      if (!last || last.timestamp <= 0) continue;
      const newer: Array<{ path: string; timestamp: number; commit: string }> = [];
      for (const file of watched) {
        if (file.path === instructionFile.path) continue;
        const commit = git.lastCommitByPath[file.path];
        if (!commit || commit.timestamp <= 0) continue;
        if (commit.timestamp > last.timestamp) newer.push({ path: file.path, timestamp: commit.timestamp, commit: commit.commit });
      }
      if (newer.length === 0) continue;
      newer.sort((a, b) => b.timestamp - a.timestamp || a.path.localeCompare(b.path));
      const top = newer[0];
      if (!top) continue;
      const raw = repo.texts.get(instructionFile.path) ?? "";
      const firstLine = raw.replace(/\r\n/g, "\n").split("\n").find((line) => line.trim().length > 0)?.trim() ?? instructionFile.title ?? basename(instructionFile.path);
      const instructionAt = new Date(last.timestamp * 1000).toISOString();
      const instructionSubject = commitSubject.get(last.commit) ?? "";
      drafts.push({
        ruleId: "outdated-documentation",
        filePath: instructionFile.path,
        lineStart: 1,
        lineEnd: 1,
        originalText: firstLine.slice(0, 2000),
        identity: `outdated:${instructionFile.path}`,
        evidence: [
          {
            kind: "git-history",
            filePath: instructionFile.path,
            summary: `Instruction file last changed in commit ${last.commit.slice(0, 10)} (${instructionAt})${instructionSubject ? ` — "${instructionSubject}"` : ""}.`,
          },
          ...newer.slice(0, 5).map((change) => ({
            kind: "git-history",
            filePath: change.path,
            summary: `${change.path} changed later in commit ${change.commit.slice(0, 10)} (${new Date(change.timestamp * 1000).toISOString()})${commitSubject.get(change.commit) ? ` — "${commitSubject.get(change.commit)}"` : ""}.`,
          })),
        ],
        explanation: `"${instructionFile.path}" was last modified in commit ${last.commit.slice(0, 10)} on ${instructionAt}, but ${newer.length} manifest/build/configuration file(s) changed afterwards, most recently ${top.path} (${new Date(top.timestamp * 1000).toISOString()}). The documented commands, setup steps, or architecture may be stale. Review the instruction file against the newer project changes.`,
        confidence: { level: "medium", basis: "Derived from commit timestamps in the local Git history (limited to the inspected commit window)." },
        suggestedCorrection: manual(`Review "${instructionFile.path}" against changes made after commit ${last.commit.slice(0, 10)}, especially in ${top.path}.`),
      });
    }
  }

  // --------------------------------------------------- environment mismatch rule
  for (const instruction of instructions) {
    if (instruction.category !== "environment" || dataString(instruction, "via") !== "runtime-version") continue;
    const runtime = dataString(instruction, "runtime");
    const docVersion = dataString(instruction, "minVersion");
    const rawVersion = dataString(instruction, "rawVersion") ?? docVersion;
    const rawOperator = dataString(instruction, "rawOperator") ?? "";
    if (!runtime || !docVersion) continue;
    const repoRequirements = facts.envRequirements.filter((requirement) => requirement.name === runtime && requirement.version);
    if (repoRequirements.length === 0) continue;
    const precision = Math.min(3, Math.max(1, (rawVersion ?? "0").split(".").length));
    const docParts = docVersion.split(".").map((part) => Number.parseInt(part, 10) || 0);
    const conflicting = repoRequirements.filter((requirement) => {
      const repoParts = (requirement.version ?? "0.0.0").split(".").map((part) => Number.parseInt(part, 10) || 0);
      for (let index = 0; index < precision; index += 1) {
        if ((docParts[index] ?? 0) !== (repoParts[index] ?? 0)) return true;
      }
      return false;
    });
    if (conflicting.length === 0) continue;
    const exact = rawOperator.startsWith("=");
    drafts.push({
      ruleId: "environment-mismatch",
      filePath: instruction.filePath,
      lineStart: instruction.lineStart,
      lineEnd: instruction.lineEnd,
      originalText: instruction.originalText,
      identity: `env:${runtime}:${docVersion}:${precision}`,
      evidence: [
        evidenceFromInstruction(instruction, `Documented runtime requirement: ${runtime} ${rawOperator || ""}${rawVersion}.`),
        ...conflicting.slice(0, 4).map((requirement) => ({
          kind: "runtime-config",
          filePath: requirement.evidence.split("#")[0],
          summary: `Repository declares ${runtime} ${requirement.version} via ${requirement.evidence}.`,
        })),
      ],
      explanation: `The instruction states a ${runtime} version of "${rawOperator}${rawVersion}", which conflicts with the repository's declared ${runtime} requirement ${conflicting
        .map((requirement) => `${requirement.version} (${requirement.evidence})`)
        .join(", ")}. Align the documented runtime version with the repository configuration (or update the configuration if the documentation is the intended target).`,
      confidence: exact
        ? { level: "high", basis: "Both the documented runtime version and the repository runtime configuration were parsed explicitly." }
        : { level: "medium", basis: "Documented range and repository-pinned version were compared on the specified version components." },
      suggestedCorrection: manual(`Update the documented ${runtime} version to match ${conflicting[0]?.version ?? "the repository configuration"}, or update the repository's runtime configuration.`),
    });
  }

  // ------------------------------------------------------------------ finalize
  const disabled = new Set(config.disabledRules);
  const byId = new Map<string, Finding>();
  const rank = (level: "high" | "medium" | "low"): number => (level === "high" ? 3 : level === "medium" ? 2 : 1);
  for (const draft of drafts) {
    if (disabled.has(draft.ruleId)) continue;
    const rule = getRule(draft.ruleId);
    if (!rule) continue;
    const id = `gc-${shortHash([draft.ruleId, draft.filePath, draft.identity].join("|"), 12)}`;
    const severity: Severity = config.severityOverrides[draft.ruleId] ?? rule.defaultSeverity;
    const finding: Finding = {
      id,
      ruleId: draft.ruleId,
      family: rule.family,
      title: rule.title,
      severity,
      filePath: draft.filePath,
      lineStart: draft.lineStart,
      lineEnd: draft.lineEnd,
      originalText: draft.originalText.slice(0, 2000),
      evidence: draft.evidence,
      explanation: draft.explanation.slice(0, 2000),
      confidence: draft.confidence,
      suggestedCorrection: draft.suggestedCorrection,
      verificationStatus: "unverified",
    };
    const existing = byId.get(id);
    if (!existing || rank(finding.confidence.level) > rank(existing.confidence.level)) {
      byId.set(id, finding);
    }
  }
  const severityRank = (severity: Severity): number => SEVERITY_ORDER.indexOf(severity);
  return Array.from(byId.values()).sort(
    (a, b) =>
      severityRank(a.severity) - severityRank(b.severity) ||
      a.filePath.localeCompare(b.filePath) ||
      a.lineStart - b.lineStart ||
      a.ruleId.localeCompare(b.ruleId) ||
      a.id.localeCompare(b.id),
  );
}

export type { FindingDraft };
