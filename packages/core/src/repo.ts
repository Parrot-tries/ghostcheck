import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename as pathBasename, join, resolve } from "node:path";
import type { FileKind, GhostcheckConfig, RepositoryFile, ScanLimits } from "@ghostcheck/shared";
import { DEFAULT_CONFIG } from "./config.js";
import { classifyFile, shouldReadText } from "./files.js";
import { BUILTIN_IGNORED_DIRS, compileIgnoreRules, isIgnoredByRules, parseIgnoreLines, readIgnoreFile } from "./ignore.js";
import type { IgnoreRule, RawIgnoreRule } from "./ignore.js";
import { errorMessage, toPosix } from "./util.js";

export class ScanCancelledError extends Error {
  constructor() {
    super("Scan cancelled");
    this.name = "ScanCancelledError";
  }
}

export class ScanTimeoutError extends Error {
  constructor(maxDurationMs: number) {
    super(`Scan exceeded the maximum duration of ${maxDurationMs} ms`);
    this.name = "ScanTimeoutError";
  }
}

export interface ScanProgress {
  stage: string;
  filesFound: number;
  currentPath?: string;
}

export interface IngestedRepository {
  rootDir: string;
  rootName: string;
  files: RepositoryFile[];
  texts: Map<string, string>;
  limits: ScanLimits;
}

export interface IngestOptions {
  config?: Partial<GhostcheckConfig>;
  onProgress?: (progress: ScanProgress) => void;
  shouldCancel?: () => boolean;
  /** Extra ignore rules loaded from an uploaded archive's root, if any. */
  extraIgnoreRules?: RawIgnoreRule[];
  /** Skip reading files if they exceed this many bytes (defaults to config.maxFileBytes). */
  textReadLimitBytes?: number;
}

const ROOT_MARKERS = new Set([
  ".git",
  "AGENTS.md",
  "CLAUDE.md",
  ".cursorrules",
  "README.md",
  "package.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "Gemfile",
  "composer.json",
  "pom.xml",
  "build.gradle",
  "Makefile",
]);

async function hasRootMarker(dir: string): Promise<boolean> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.some((entry) => ROOT_MARKERS.has(entry.name) && !entry.isSymbolicLink());
  } catch {
    return false;
  }
}

/**
 * Resolve the repository root. If the selected directory does not look like a
 * repository root but contains exactly one non-ignored subdirectory that does
 * (common after extracting a ZIP with a top-level wrapper folder), descend into it.
 */
export async function detectRepositoryRoot(selectedPath: string): Promise<string> {
  const resolved = resolve(selectedPath);
  const info = await stat(resolved);
  if (!info.isDirectory()) {
    throw new Error(`Repository path is not a directory: ${resolved}`);
  }
  const real = await realpath(resolved);
  if (await hasRootMarker(real)) return real;
  const entries = (await readdir(real, { withFileTypes: true })).filter((entry) => !entry.name.startsWith("."));
  const directories = entries.filter((entry) => entry.isDirectory());
  if (entries.length === 1 && directories.length === 1) {
    const child = join(real, directories[0]!.name);
    if (await hasRootMarker(child)) return await realpath(child);
  }
  return real;
}

async function readTextFile(absPath: string): Promise<{ text: string; isBinary: boolean }> {
  const buffer = await readFile(absPath);
  const probeLength = Math.min(buffer.length, 8192);
  for (let i = 0; i < probeLength; i += 1) {
    if (buffer[i] === 0) return { text: "", isBinary: true };
  }
  return { text: buffer.toString("utf8"), isBinary: false };
}

export async function ingestRepository(selectedPath: string, options: IngestOptions = {}): Promise<IngestedRepository> {
  const config: GhostcheckConfig = {
    ...DEFAULT_CONFIG,
    ...options.config,
    disabledRules: options.config?.disabledRules ?? [],
    severityOverrides: options.config?.severityOverrides ?? {},
    ignore: options.config?.ignore ?? [],
  };
  const deadline = Date.now() + config.maxDurationMs;
  const checkLimits = (): void => {
    if (options.shouldCancel?.()) throw new ScanCancelledError();
    if (Date.now() > deadline) throw new ScanTimeoutError(config.maxDurationMs);
  };

  const rootDir = await detectRepositoryRoot(selectedPath);
  const rootName = pathBasename(rootDir) || "repository";
  const limits: ScanLimits = {
    maxFiles: config.maxFiles,
    maxTotalBytes: config.maxTotalBytes,
    maxFileBytes: config.maxFileBytes,
    maxDurationMs: config.maxDurationMs,
    instructionsTruncated: false,
    textFilesSkipped: 0,
    symlinksSkipped: 0,
    warnings: [],
  };
  const files: RepositoryFile[] = [];
  const texts = new Map<string, string>();

  // Root ignore sources: .gitignore, .ghostcheckignore, and config.ignore.
  const rootRaw: RawIgnoreRule[] = [];
  rootRaw.push(...(await readIgnoreFile(rootDir, ".gitignore", "")));
  rootRaw.push(...(await readIgnoreFile(rootDir, ".ghostcheckignore", "")));
  rootRaw.push(...parseIgnoreLines(config.ignore.join("\n"), ""));
  rootRaw.push(...(options.extraIgnoreRules ?? []));
  const rootRules = compileIgnoreRules(rootRaw);

  let stoppedByLimit = false;
  let totalBytes = 0;
  const textLimit = options.textReadLimitBytes ?? config.maxFileBytes;

  const walk = async (absDir: string, relDir: string, inheritedRules: IgnoreRule[]): Promise<void> => {
    if (stoppedByLimit) return;
    checkLimits();
    let rules = inheritedRules;
    if (relDir !== "") {
      const raw = await readIgnoreFile(rootDir, `${relDir}/.gitignore`, relDir);
      if (raw.length > 0) {
        rules = [...inheritedRules, ...compileIgnoreRules(raw)];
      }
    }
    let entries;
    try {
      entries = await readdir(absDir, { withFileTypes: true });
    } catch (error) {
      limits.warnings.push(`Could not read directory '${relDir || "."}': ${errorMessage(error)}`);
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (stoppedByLimit) return;
      checkLimits();
      if (entry.name === ".git" || entry.name === ".gitignore" || entry.name === ".ghostcheckignore") continue;
      const rel = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
      const pathPosix = toPosix(rel);
      const abs = join(absDir, entry.name);

      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        limits.symlinksSkipped += 1;
        continue;
      }
      if (!isDir && !isFile) {
        // Some Windows junctions are reported as files/directories with attributes;
        // fall back to lstat without ever following a link.
        let info;
        try {
          info = await lstat(abs);
        } catch {
          continue;
        }
        if (info.isSymbolicLink()) {
          limits.symlinksSkipped += 1;
          continue;
        }
        isDir = info.isDirectory();
        isFile = info.isFile();
        if (!isDir && !isFile) continue;
      }

      if (isDir) {
        if (BUILTIN_IGNORED_DIRS.has(entry.name)) continue;
        if (isIgnoredByRules(pathPosix, true, rules)) continue;
        await walk(abs, pathPosix, rules);
        continue;
      }

      if (!isFile) continue;
      if (isIgnoredByRules(pathPosix, false, rules)) continue;

      let size: number;
      try {
        size = (await lstat(abs)).size;
      } catch (error) {
        limits.warnings.push(`Could not stat '${pathPosix}': ${errorMessage(error)}`);
        continue;
      }
      if (files.length >= config.maxFiles) {
        limits.warnings.push(
          `Repository file count exceeds maxFiles (${config.maxFiles}); scan covers the first ${files.length} files in deterministic path order.`,
        );
        stoppedByLimit = true;
        return;
      }
      if (totalBytes + size > config.maxTotalBytes) {
        limits.warnings.push(
          `Repository size exceeds maxTotalBytes (${config.maxTotalBytes}); scan stopped at ${files.length} files and ${totalBytes} bytes.`,
        );
        stoppedByLimit = true;
        return;
      }
      totalBytes += size;
      const kind: FileKind = classifyFile(pathPosix);
      files.push({ path: pathPosix, size, kind });
      if (shouldReadText(kind)) {
        if (size > textLimit) {
          limits.textFilesSkipped += 1;
          limits.warnings.push(`Skipped reading text for '${pathPosix}' because it exceeds the per-file limit (${textLimit} bytes).`);
        } else {
          try {
            const { text, isBinary } = await readTextFile(abs);
            if (isBinary) {
              limits.textFilesSkipped += 1;
              limits.warnings.push(`Skipped binary-looking file '${pathPosix}'.`);
            } else {
              texts.set(pathPosix, text);
            }
          } catch (error) {
            limits.textFilesSkipped += 1;
            limits.warnings.push(`Could not read '${pathPosix}': ${errorMessage(error)}`);
          }
        }
      }
      if (files.length % 100 === 0) {
        options.onProgress?.({ stage: "Scanning repository files", filesFound: files.length, currentPath: pathPosix });
      }
    }
  };

  options.onProgress?.({ stage: "Scanning repository files", filesFound: 0 });
  await walk(rootDir, "", rootRules);
  options.onProgress?.({ stage: "Repository files scanned", filesFound: files.length });

  return { rootDir, rootName, files, texts, limits };
}

export function listIngestedInstructionCandidates(repo: IngestedRepository): string[] {
  return repo.files.filter((file) => file.kind === "instruction").map((file) => file.path);
}
