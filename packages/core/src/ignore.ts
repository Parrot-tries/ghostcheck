import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { toPosix } from "./util.js";

export const BUILTIN_IGNORED_DIRS: ReadonlySet<string> = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "build",
  "out",
  "coverage",
  ".turbo",
  ".cache",
  ".parcel-cache",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  "vendor",
  "target",
  ".gradle",
  ".idea",
  ".svelte-kit",
  ".nuxt",
  "bower_components",
  "Pods",
  "DerivedData",
  ".eggs",
  ".tox",
]);

export interface IgnoreRule {
  baseDir: string;
  regex: RegExp;
  negated: boolean;
  dirOnly: boolean;
  anchored: boolean;
  source: string;
}

export interface RawIgnoreRule {
  baseDir: string;
  pattern: string;
}

function globBodyToRegexSource(glob: string): string {
  let out = "";
  let i = 0;
  while (i < glob.length) {
    const ch = glob[i]!;
    if (ch === "\\" && i + 1 < glob.length) {
      out += escapeRegex(glob[i + 1]!);
      i += 2;
      continue;
    }
    if (ch === "*") {
      if (glob[i + 1] === "*") {
        // "**" matches across path segments.
        const prevIsSlashOrStart = i === 0 || glob[i - 1] === "/";
        const nextIsSlash = glob[i + 2] === "/";
        if (prevIsSlashOrStart && nextIsSlash) {
          out += "(?:.*/)?";
          i += 3;
          continue;
        }
        if (prevIsSlashOrStart && i + 2 === glob.length) {
          out += ".*";
          i += 2;
          continue;
        }
        out += ".*";
        i += 2;
        continue;
      }
      out += "[^/]*";
      i += 1;
      continue;
    }
    if (ch === "?") {
      out += "[^/]";
      i += 1;
      continue;
    }
    if (ch === "[") {
      const end = glob.indexOf("]", i + 1);
      if (end > i + 1) {
        let cls = glob.slice(i + 1, end);
        if (cls.startsWith("!")) cls = "^" + cls.slice(1);
        out += "[" + cls.replace(/\\/g, "\\\\") + "]";
        i = end + 1;
        continue;
      }
      out += "\\[";
      i += 1;
      continue;
    }
    out += escapeRegex(ch);
    i += 1;
  }
  return out;
}

function escapeRegex(ch: string): string {
  return /[.*+?^${}()|[\]\\]/.test(ch) ? "\\" + ch : ch;
}

export function parseIgnoreLines(content: string, baseDir: string): RawIgnoreRule[] {
  const rules: RawIgnoreRule[] = [];
  for (const rawLine of content.replace(/\r\n/g, "\n").split("\n")) {
    let line = rawLine.replace(/\s+$/, "");
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("\\#") || line.startsWith("\\!")) line = line.slice(1);
    rules.push({ baseDir, pattern: line });
  }
  return rules;
}

export function compileIgnoreRules(rawRules: RawIgnoreRule[]): IgnoreRule[] {
  const compiled: IgnoreRule[] = [];
  for (const raw of rawRules) {
    let pattern = raw.pattern.trim();
    if (!pattern) continue;
    let negated = false;
    if (pattern.startsWith("!")) {
      negated = true;
      pattern = pattern.slice(1);
    }
    let dirOnly = false;
    if (pattern.endsWith("/")) {
      dirOnly = true;
      pattern = pattern.replace(/\/+$/, "");
    }
    if (!pattern) continue;
    let anchored = false;
    if (pattern.startsWith("/")) {
      anchored = true;
      pattern = pattern.replace(/^\/+/, "");
    }
    if (pattern.includes("/")) anchored = true;
    const body = globBodyToRegexSource(pattern);
    const source = anchored ? `^${body}$` : `(?:^|/)${body}$`;
    try {
      compiled.push({
        baseDir: toPosix(raw.baseDir).replace(/\/+$/, ""),
        regex: new RegExp(source),
        negated,
        dirOnly,
        anchored,
        source: raw.pattern,
      });
    } catch {
      // A malformed ignore pattern is ignored rather than crashing the scan.
    }
  }
  return compiled;
}

export function isIgnoredByRules(relPath: string, isDir: boolean, rules: readonly IgnoreRule[]): boolean {
  const path = toPosix(relPath);
  let ignored = false;
  for (const rule of rules) {
    let local = path;
    if (rule.baseDir) {
      if (!path.startsWith(rule.baseDir + "/")) continue;
      local = path.slice(rule.baseDir.length + 1);
    }
    if (rule.dirOnly && !isDir) continue;
    if (rule.regex.test(local)) {
      ignored = !rule.negated;
    }
  }
  return ignored;
}

export async function readIgnoreFile(rootDir: string, relativePath: string, baseDir: string): Promise<RawIgnoreRule[]> {
  try {
    const content = await readFile(join(rootDir, relativePath), "utf8");
    return parseIgnoreLines(content, baseDir);
  } catch {
    return [];
  }
}
