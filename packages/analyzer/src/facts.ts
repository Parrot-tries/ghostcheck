import type { DependencyFact, ManifestSummary, RepoFacts, ScriptFact } from "@ghostcheck/shared";
import {
  basename,
  dirname,
  extname,
  isLockfile,
  type IngestedRepository,
} from "@ghostcheck/core";
import { FRAMEWORKS, type FrameworkDef } from "./catalog.js";
import { normalizeVersion } from "./extract.js";

export interface AnalysisContext {
  repo: IngestedRepository;
  facts: RepoFacts;
  depNames: Set<string>;
  scriptsByManifest: Map<string, Record<string, string>>;
  configContent: (filePattern: RegExp, includes: string) => boolean;
  pathMatches: (pattern: RegExp) => string | null;
}

export function normalizeDepName(name: string, ecosystem: string): string {
  const lower = name.trim().toLowerCase();
  if (ecosystem === "python") return lower.replace(/_/g, "-");
  return lower;
}

export function buildDepSet(facts: RepoFacts): Set<string> {
  const set = new Set<string>();
  for (const dep of facts.dependencies) {
    set.add(normalizeDepName(dep.name, dep.ecosystem));
  }
  return set;
}

export function getPackageManagerEvidence(facts: RepoFacts, name: string): string[] {
  return facts.packageManagers.find((pm) => pm.name === name)?.evidence ?? [];
}

export function getFrameworkEvidence(facts: RepoFacts, id: string): string[] {
  return facts.frameworks.find((entry) => entry.name === id)?.evidence ?? [];
}

export function getScriptsForManifest(facts: RepoFacts, manifest: string): Record<string, string> {
  return facts.manifests.find((entry) => entry.path === manifest)?.scripts ?? {};
}

function firstNumberVersion(raw: string): string | null {
  const match = /\d+(?:\.\d+){0,2}/.exec(raw);
  return match ? normalizeVersion(match[0]) : null;
}

function lineMatches(text: string, startMarker: RegExp, endMarker: RegExp = /^\s*\[/): string[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const collected: string[] = [];
  let active = false;
  for (const line of lines) {
    if (startMarker.test(line)) {
      active = true;
      if (endMarker.test(line) && !startMarker.test("")) {
        // Single-line sections are uncommon in the formats parsed here.
      }
      continue;
    }
    if (active && endMarker.test(line)) {
      active = false;
      continue;
    }
    if (active) collected.push(line);
  }
  return collected;
}

function stripTomlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "#" && !inSingle && !inDouble) return line.slice(0, i);
  }
  return line;
}

interface ManifestParseOutput {
  summary: ManifestSummary;
  deps: DependencyFact[];
  scripts: ScriptFact[];
  packageManagerField?: string;
  envRequirements: Array<{ name: string; version: string; evidence: string }>;
  poetryDetected: boolean;
}

function emptyParse(path: string, ecosystem: string): ManifestParseOutput {
  return {
    summary: { path, ecosystem, dependencyCount: 0, scripts: {} },
    deps: [],
    scripts: [],
    envRequirements: [],
    poetryDetected: false,
  };
}

function parsePackageJson(path: string, text: string): ManifestParseOutput {
  const out = emptyParse(path, "javascript");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return out;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return out;
  const record = data as Record<string, unknown>;
  if (typeof record.name === "string") out.summary.name = record.name;
  if (typeof record.packageManager === "string" && record.packageManager.trim()) {
    out.summary.packageManagerField = record.packageManager.trim();
    out.packageManagerField = record.packageManager.trim();
  }
  const sections: Array<[string, DependencyFact["kind"]]> = [
    ["dependencies", "runtime"],
    ["devDependencies", "development"],
    ["peerDependencies", "peer"],
    ["optionalDependencies", "optional"],
  ];
  for (const [section, kind] of sections) {
    const value = record[section];
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    for (const [name, version] of Object.entries(value as Record<string, unknown>)) {
      const cleanName = name.trim().toLowerCase();
      if (!cleanName) continue;
      out.deps.push({ name: cleanName, version: typeof version === "string" ? version : undefined, ecosystem: "javascript", manifest: path, kind });
    }
  }
  if (record.scripts && typeof record.scripts === "object" && !Array.isArray(record.scripts)) {
    for (const [name, command] of Object.entries(record.scripts as Record<string, unknown>)) {
      if (typeof command !== "string") continue;
      out.summary.scripts[name] = command;
      out.scripts.push({ manifest: path, name, command });
    }
  }
  if (record.engines && typeof record.engines === "object" && !Array.isArray(record.engines)) {
    for (const [engine, raw] of Object.entries(record.engines as Record<string, unknown>)) {
      if (typeof raw !== "string") continue;
      const normalizedEngine = engine.toLowerCase() === "node" ? "node" : engine.toLowerCase();
      if (normalizedEngine !== "node" && normalizedEngine !== "npm") continue;
      const version = firstNumberVersion(raw);
      if (version) out.envRequirements.push({ name: normalizedEngine, version, evidence: `${path}#engines.${engine} (${raw})` });
    }
  }
  out.summary.dependencyCount = out.deps.length;
  return out;
}

function parseRequirementsTxt(path: string, text: string): ManifestParseOutput {
  const out = emptyParse(path, "python");
  const base = basename(path).toLowerCase();
  const kind: DependencyFact["kind"] = /(dev|test|lint|doc)/.test(base) ? "development" : "runtime";
  const seen = new Set<string>();
  for (const rawLine of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line || line.startsWith("-") || line.includes("://") || line.startsWith("git+")) continue;
    const match = /^([A-Za-z0-9][A-Za-z0-9_.-]*)/.exec(line);
    if (!match) continue;
    const name = normalizeDepName(match[1] ?? "", "python");
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.deps.push({ name, ecosystem: "python", manifest: path, kind });
  }
  out.summary.dependencyCount = out.deps.length;
  return out;
}

function parsePyprojectToml(path: string, text: string): ManifestParseOutput {
  const out = emptyParse(path, "python");
  const clean = text.replace(/\r\n/g, "\n");
  const poetry = /\[tool\.poetry\]/.test(clean);
  out.poetryDetected = poetry;
  const projectSection = lineMatches(clean, /^\s*\[project\]\s*$/)?.join("\n") ?? "";
  const poetrySection = lineMatches(clean, /^\s*\[tool\.poetry\]\s*$/)?.join("\n") ?? "";
  const nameMatch = /^\s*name\s*=\s*["']([^"']+)["']/m.exec(poetry ? poetrySection : projectSection) ?? /^\s*name\s*=\s*["']([^"']+)["']/m.exec(clean);
  if (nameMatch) out.summary.name = nameMatch[1];
  const requiresPython = /^\s*requires-python\s*=\s*["']([^"']+)["']/m.exec(projectSection)?.[1];
  if (requiresPython) {
    const version = firstNumberVersion(requiresPython);
    if (version) out.envRequirements.push({ name: "python", version, evidence: `${path}#project.requires-python (${requiresPython})` });
  }
  // [project] dependencies = [ ... ]
  const depArrayMatch = /^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m.exec(projectSection);
  if (depArrayMatch) {
    for (const raw of depArrayMatch[1]?.matchAll(/["']([^"']+)["']/g) ?? []) {
      const spec = raw[1] ?? "";
      const pkg = /^([A-Za-z0-9][A-Za-z0-9_.-]*)/.exec(spec)?.[1];
      if (!pkg) continue;
      out.deps.push({ name: normalizeDepName(pkg, "python"), ecosystem: "python", manifest: path, kind: "runtime" });
    }
  }
  // [project.optional-dependencies] group = [ ... ]
  const optionalLines = lineMatches(clean, /^\s*\[project\.optional-dependencies\]\s*$/);
  const optionalText = optionalLines.join("\n");
  if (optionalText) {
    const groupRegex = /^\s*([A-Za-z0-9_.-]+)\s*=\s*\[([\s\S]*?)\]/gm;
    let groupMatch: RegExpExecArray | null;
    while ((groupMatch = groupRegex.exec(optionalText)) !== null) {
      const group = (groupMatch[1] ?? "").toLowerCase();
      const kind: DependencyFact["kind"] = /(dev|test|lint|doc)/.test(group) ? "development" : "optional";
      for (const raw of (groupMatch[2] ?? "").matchAll(/["']([^"']+)["']/g)) {
        const pkg = /^([A-Za-z0-9][A-Za-z0-9_.-]*)/.exec(raw[1] ?? "")?.[1];
        if (pkg) out.deps.push({ name: normalizeDepName(pkg, "python"), ecosystem: "python", manifest: path, kind });
      }
    }
  }
  if (poetry) {
    const collectPoetrySection = (sectionRegex: RegExp, kind: DependencyFact["kind"]): void => {
      const section = lineMatches(clean, sectionRegex).join("\n");
      for (const rawLine of section.split("\n")) {
        const line = stripTomlComment(rawLine).trim();
        const match = /^([A-Za-z0-9][A-Za-z0-9_.-]*)\s*=\s*(.+)$/.exec(line);
        if (!match) continue;
        const name = (match[1] ?? "").toLowerCase();
        if (name === "python") continue;
        out.deps.push({ name: normalizeDepName(name, "python"), ecosystem: "python", manifest: path, kind });
      }
    };
    collectPoetrySection(/^\s*\[tool\.poetry\.dependencies\]\s*$/, "runtime");
    collectPoetrySection(/^\s*\[tool\.poetry\.dev-dependencies\]\s*$/, "development");
    collectPoetrySection(/^\s*\[tool\.poetry\.group\.[A-Za-z0-9_-]+\.dependencies\]\s*$/, "development");
  }
  // Deduplicate dependencies by name + kind.
  const seen = new Set<string>();
  out.deps = out.deps.filter((dep) => {
    const key = `${dep.name}|${dep.kind}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  out.summary.dependencyCount = out.deps.length;
  return out;
}

function parsePipfile(path: string, text: string): ManifestParseOutput {
  const out = emptyParse(path, "python");
  const clean = text.replace(/\r\n/g, "\n");
  const parseSection = (sectionName: string, kind: DependencyFact["kind"]): void => {
    const section = lineMatches(clean, new RegExp(`^\\s*\\[${sectionName}\\]\\s*$`)).join("\n");
    for (const rawLine of section.split("\n")) {
      const line = stripTomlComment(rawLine).trim();
      const match = /^["']?([A-Za-z0-9][A-Za-z0-9_.-]*)["']?\s*=/.exec(line);
      if (!match) continue;
      out.deps.push({ name: normalizeDepName(match[1] ?? "", "python"), ecosystem: "python", manifest: path, kind });
    }
  };
  parseSection("packages", "runtime");
  parseSection("dev-packages", "development");
  out.summary.dependencyCount = out.deps.length;
  return out;
}

function parseCargoToml(path: string, text: string): ManifestParseOutput {
  const out = emptyParse(path, "rust");
  const clean = text.replace(/\r\n/g, "\n");
  const packageSection = lineMatches(clean, /^\s*\[package\]\s*$/).join("\n");
  const nameMatch = /^\s*name\s*=\s*["']([^"']+)["']/m.exec(packageSection);
  if (nameMatch) out.summary.name = nameMatch[1];
  const rustVersion = /^\s*rust-version\s*=\s*["']([^"']+)["']/m.exec(packageSection)?.[1];
  if (rustVersion) {
    const version = firstNumberVersion(rustVersion);
    if (version) out.envRequirements.push({ name: "rust", version, evidence: `${path}#package.rust-version (${rustVersion})` });
  }
  const sections: Array<[RegExp, DependencyFact["kind"]]> = [
    [/^\s*\[(?:workspace\.)?dependencies\]\s*$/, "runtime"],
    [/^\s*\[dev-dependencies\]\s*$/, "development"],
    [/^\s*\[build-dependencies\]\s*$/, "development"],
  ];
  for (const [regex, kind] of sections) {
    const section = lineMatches(clean, regex).join("\n");
    for (const rawLine of section.split("\n")) {
      const line = stripTomlComment(rawLine).trim();
      const match = /^([A-Za-z0-9][A-Za-z0-9_-]*)\s*=\s*(.+)$/.exec(line);
      if (!match) continue;
      const depName = (match[1] ?? "").toLowerCase();
      const value = match[2] ?? "";
      const version = /version\s*=\s*["']([^"']+)["']/.exec(value)?.[1] ?? (/^["']([^"']+)["']/.exec(value)?.[1] ?? undefined);
      out.deps.push({ name: normalizeDepName(depName, "rust"), version, ecosystem: "rust", manifest: path, kind });
    }
  }
  const seen = new Set<string>();
  out.deps = out.deps.filter((dep) => {
    if (seen.has(dep.name)) return false;
    seen.add(dep.name);
    return true;
  });
  out.summary.dependencyCount = out.deps.length;
  return out;
}

function parseGoMod(path: string, text: string): ManifestParseOutput {
  const out = emptyParse(path, "go");
  const clean = text.replace(/\r\n/g, "\n");
  const moduleMatch = /^\s*module\s+(\S+)/m.exec(clean);
  if (moduleMatch) out.summary.name = moduleMatch[1];
  const goVersion = /^\s*go\s+(\d+(?:\.\d+){0,2})\b/m.exec(clean)?.[1];
  if (goVersion) out.envRequirements.push({ name: "go", version: normalizeVersion(goVersion), evidence: `${path}#go (${goVersion})` });
  const requireLines: string[] = [];
  let inBlock = false;
  for (const rawLine of clean.split("\n")) {
    const line = rawLine.replace(/\/\/.*$/, "").trim();
    if (/^require\s*\($/.test(line)) {
      inBlock = true;
      continue;
    }
    if (inBlock && line === ")") {
      inBlock = false;
      continue;
    }
    if (inBlock && line) requireLines.push(line);
    else if (/^require\s+/.test(line)) requireLines.push(line.replace(/^require\s+/, "").trim());
  }
  for (const line of requireLines) {
    const [depName, version] = line.split(/\s+/);
    if (!depName) continue;
    out.deps.push({ name: depName.toLowerCase(), version, ecosystem: "go", manifest: path, kind: "runtime" });
  }
  out.summary.dependencyCount = out.deps.length;
  return out;
}

function parseGemfile(path: string, text: string): ManifestParseOutput {
  const out = emptyParse(path, "ruby");
  const clean = text.replace(/\r\n/g, "\n");
  for (const rawLine of clean.split("\n")) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const match = /^gem\s+["']([^"']+)["'](?:\s*,\s*["']([^"']+)["'])?/.exec(line);
    if (!match) continue;
    const group = /group:\s*(?::(\w+)|\[([^\]]+)\])/.exec(line);
    const groups = `${group?.[1] ?? ""} ${group?.[2] ?? ""}`;
    const kind: DependencyFact["kind"] = /(development|test)/.test(groups) ? "development" : "runtime";
    out.deps.push({ name: (match[1] ?? "").toLowerCase(), version: match[2], ecosystem: "ruby", manifest: path, kind });
  }
  out.summary.dependencyCount = out.deps.length;
  return out;
}

function parseComposerJson(path: string, text: string): ManifestParseOutput {
  const out = emptyParse(path, "php");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return out;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return out;
  const record = data as Record<string, unknown>;
  if (typeof record.name === "string") out.summary.name = record.name;
  for (const [section, kind] of [["require", "runtime"], ["require-dev", "development"]] as Array<[string, DependencyFact["kind"]]>) {
    const deps = record[section];
    if (!deps || typeof deps !== "object" || Array.isArray(deps)) continue;
    for (const [name, version] of Object.entries(deps as Record<string, unknown>)) {
      if (name === "php" || name.startsWith("ext-") || name.startsWith("lib-") || name.startsWith("composer-")) continue;
      const colon = name.indexOf("/");
      if (colon === -1) continue;
      out.deps.push({ name: name.toLowerCase(), version: typeof version === "string" ? version : undefined, ecosystem: "php", manifest: path, kind });
    }
  }
  out.summary.dependencyCount = out.deps.length;
  return out;
}

function parsePomXml(path: string, text: string): ManifestParseOutput {
  const out = emptyParse(path, "java");
  const clean = text.replace(/\r\n/g, "\n");
  const dependenciesBlock = /<dependencies>([\s\S]*?)<\/dependencies>/i.exec(clean)?.[1] ?? "";
  let match: RegExpExecArray | null;
  const depRegex = /<dependency>([\s\S]*?)<\/dependency>/gi;
  while ((match = depRegex.exec(dependenciesBlock)) !== null) {
    const block = match[1] ?? "";
    const groupId = /<groupId>\s*([^<]+?)\s*<\/groupId>/i.exec(block)?.[1];
    const artifactId = /<artifactId>\s*([^<]+?)\s*<\/artifactId>/i.exec(block)?.[1];
    if (!groupId || !artifactId) continue;
    const version = /<version>\s*([^<]+?)\s*<\/version>/i.exec(block)?.[1];
    const scope = /<scope>\s*([^<]+?)\s*<\/scope>/i.exec(block)?.[1]?.toLowerCase();
    const kind: DependencyFact["kind"] = scope === "test" ? "development" : "runtime";
    out.deps.push({
      name: `${groupId}:${artifactId}`.toLowerCase(),
      version,
      ecosystem: "java",
      manifest: path,
      kind,
    });
  }
  const artifact = /<artifactId>\s*([^<]+?)\s*<\/artifactId>/i.exec(clean)?.[1];
  if (artifact) out.summary.name = artifact;
  out.summary.dependencyCount = out.deps.length;
  return out;
}

function parseGradle(path: string, text: string): ManifestParseOutput {
  const out = emptyParse(path, "java");
  const clean = text.replace(/\r\n/g, "\n");
  const regex = /^\s*(implementation|api|compileOnly|runtimeOnly|testImplementation|testRuntimeOnly|kapt|annotationProcessor)\s*\(?\s*["']([^"']+)["']/gm;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(clean)) !== null) {
    const config = match[1] ?? "";
    out.deps.push({
      name: (match[2] ?? "").toLowerCase(),
      ecosystem: "java",
      manifest: path,
      kind: config.startsWith("test") ? "development" : "runtime",
    });
  }
  out.summary.dependencyCount = out.deps.length;
  return out;
}

function parseMakefile(path: string, text: string): ManifestParseOutput {
  const out = emptyParse(path, "make");
  const clean = text.replace(/\r\n/g, "\n");
  for (const rawLine of clean.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith(".")) continue;
    if (/^[A-Za-z0-9_][A-Za-z0-9_.-]*\s*:(?!=)/.test(line)) {
      const target = line.slice(0, line.indexOf(":")).trim();
      if (!target.includes("$")) out.scripts.push({ manifest: path, name: target, command: `make ${target}` });
    }
  }
  for (const script of out.scripts) out.summary.scripts[script.name] = script.command;
  return out;
}

function parseSimpleManifest(path: string, text: string): ManifestParseOutput {
  const base = basename(path).toLowerCase();
  const lower = base;
  let ecosystem = "other";
  if (lower === "dockerfile" || lower.startsWith("dockerfile.")) ecosystem = "docker";
  else if (lower.startsWith("docker-compose") || lower === "compose.yml" || lower === "compose.yaml") ecosystem = "docker";
  else if (lower === "cmakelists.txt") ecosystem = "cmake";
  else if (lower === "justfile") ecosystem = "just";
  else if (lower === "taskfile.yml") ecosystem = "task";
  else if (lower === "procfile") ecosystem = "procfile";
  else if (lower === "environment.yml" || lower === "environment.yaml") ecosystem = "conda";
  else if (lower === "mix.exs") ecosystem = "elixir";
  else if (lower === "pubspec.yaml") ecosystem = "dart";
  else if (lower.endsWith(".csproj") || lower.endsWith(".fsproj")) ecosystem = "dotnet";
  else if (lower === "setup.py" || lower === "setup.cfg") ecosystem = "python";
  void text;
  const out = emptyParse(path, ecosystem);
  out.summary.name = base;
  return out;
}

function parseManifest(path: string, text: string): ManifestParseOutput {
  const base = basename(path).toLowerCase();
  if (base === "package.json") return parsePackageJson(path, text);
  if (/^requirements([-_.].*)?\.txt$/.test(base)) return parseRequirementsTxt(path, text);
  if (base === "pyproject.toml") return parsePyprojectToml(path, text);
  if (base === "pipfile") return parsePipfile(path, text);
  if (base === "cargo.toml") return parseCargoToml(path, text);
  if (base === "go.mod") return parseGoMod(path, text);
  if (base === "gemfile") return parseGemfile(path, text);
  if (base === "composer.json") return parseComposerJson(path, text);
  if (base === "pom.xml") return parsePomXml(path, text);
  if (base === "build.gradle" || base === "build.gradle.kts") return parseGradle(path, text);
  if (base === "makefile" || base === "gnumakefile") return parseMakefile(path, text);
  return parseSimpleManifest(path, text);
}

const LANGUAGE_BY_EXT: Record<string, string> = {
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".mts": "TypeScript",
  ".cts": "TypeScript",
  ".js": "JavaScript",
  ".jsx": "JavaScript",
  ".mjs": "JavaScript",
  ".cjs": "JavaScript",
  ".py": "Python",
  ".pyi": "Python",
  ".rs": "Rust",
  ".go": "Go",
  ".rb": "Ruby",
  ".php": "PHP",
  ".java": "Java",
  ".kt": "Kotlin",
  ".kts": "Kotlin",
  ".cs": "C#",
  ".c": "C",
  ".h": "C/C++",
  ".cc": "C++",
  ".cpp": "C++",
  ".hpp": "C++",
  ".swift": "Swift",
  ".vue": "Vue",
  ".svelte": "Svelte",
  ".astro": "Astro",
  ".sql": "SQL",
  ".sh": "Shell",
  ".ps1": "PowerShell",
  ".dart": "Dart",
  ".ex": "Elixir",
  ".exs": "Elixir",
  ".scala": "Scala",
  ".zig": "Zig",
  ".lua": "Lua",
  ".r": "R",
  ".fs": "F#",
};

const LOCKFILE_MANAGER: Record<string, string> = {
  "package-lock.json": "npm",
  "npm-shrinkwrap.json": "npm",
  "yarn.lock": "yarn",
  "pnpm-lock.yaml": "pnpm",
  "bun.lock": "bun",
  "bun.lockb": "bun",
};

export function frameworkMatchesDeps(framework: FrameworkDef, depNames: Set<string>): boolean {
  for (const dep of framework.deps) {
    if (depNames.has(dep)) return true;
    if (framework.id === "spring") {
      for (const candidate of depNames) {
        if (candidate.startsWith(dep)) return true;
      }
    }
  }
  return false;
}

export function analyzeFacts(repo: IngestedRepository): RepoFacts {
  const paths = repo.files.map((file) => file.path);
  const pathSet = new Set(paths);
  const configFiles = repo.files.filter((file) => file.kind === "config").map((file) => file.path).sort();
  const lockfiles = repo.files.filter((file) => file.kind === "lockfile").map((file) => file.path).sort();
  const manifestFiles = repo.files.filter((file) => file.kind === "manifest").map((file) => file.path).sort();

  const manifests: ManifestSummary[] = [];
  const deps: DependencyFact[] = [];
  const scripts: ScriptFact[] = [];
  const envRequirements: Array<{ name: string; version?: string; evidence: string }> = [];
  const pmEvidence = new Map<string, Set<string>>();
  const addPm = (name: string, evidence: string): void => {
    const set = pmEvidence.get(name) ?? new Set<string>();
    set.add(evidence);
    pmEvidence.set(name, set);
  };
  let hasPoetryLock = false;
  let hasUvLock = false;
  let poetryFlagFromManifest = false;
  let hasPythonManifest = false;
  let hasPackageJson = false;
  let hasRequirementsFile = false;
  let pyprojectText: string | null = null;
  let pyprojectPath: string | null = null;

  for (const path of lockfiles) {
    const base = basename(path);
    const pm = LOCKFILE_MANAGER[base];
    if (pm) addPm(pm, path);
    if (base === "poetry.lock") hasPoetryLock = true;
    if (base === "uv.lock") hasUvLock = true;
  }

  for (const manifestPath of manifestFiles) {
    const base = basename(manifestPath);
    if (base === "Cargo.toml") addPm("cargo", manifestPath);
    if (base === "go.mod") addPm("go", manifestPath);
    if (base === "Gemfile") addPm("bundler", manifestPath);
    if (base === "composer.json") addPm("composer", manifestPath);
    if (base === "pom.xml") addPm("maven", manifestPath);
    if (base === "build.gradle" || base === "build.gradle.kts") addPm("gradle", manifestPath);
    if (base === "Pipfile") hasPythonManifest = true;
    if (/^requirements([-_.].*)?\.txt$/.test(base)) {
      hasPythonManifest = true;
      hasRequirementsFile = true;
      addPm("pip", manifestPath);
    }
    if (base === "setup.py" || base === "setup.cfg") hasPythonManifest = true;
    const text = repo.texts.get(manifestPath);
    if (text === undefined) {
      manifests.push({ path: manifestPath, ecosystem: "unknown", dependencyCount: 0, scripts: {} });
      continue;
    }
    const parsed = parseManifest(manifestPath, text);
    manifests.push(parsed.summary);
    deps.push(...parsed.deps);
    scripts.push(...parsed.scripts);
    for (const env of parsed.envRequirements) envRequirements.push(env);
    if (parsed.poetryDetected) poetryFlagFromManifest = true;
    if (base === "package.json") {
      hasPackageJson = true;
      if (parsed.packageManagerField) {
        const pmName = parsed.packageManagerField.split("@")[0]?.toLowerCase() ?? "";
        if (LOCKFILE_MANAGER["package-lock.json"] && ["npm", "yarn", "pnpm", "bun"].includes(pmName)) {
          addPm(pmName, `${manifestPath}#packageManager (${parsed.packageManagerField})`);
        }
      }
    }
    if (base === "pyproject.toml") {
      hasPythonManifest = true;
      pyprojectText = text;
      pyprojectPath = manifestPath;
    }
  }

  if (poetryFlagFromManifest || hasPoetryLock) {
    addPm("poetry", pyprojectPath ? `${pyprojectPath}${poetryFlagFromManifest ? " [tool.poetry]" : ""}` : "poetry.lock");
  }
  if (hasUvLock) addPm("uv", lockfiles.find((path) => basename(path) === "uv.lock") ?? "uv.lock");
  if (hasPythonManifest && !poetryFlagFromManifest && !hasPoetryLock && !hasUvLock) {
    addPm("pip", pyprojectPath ?? "Python manifest");
  }
  void hasRequirementsFile;
  void hasPackageJson;
  void pyprojectText;

  // Runtime pin files / metadata.
  const readConfigVersion = (path: string, runtime: string, isVersionFile: boolean): void => {
    const text = repo.texts.get(path);
    if (text === undefined) return;
    if (isVersionFile) {
      const firstLine = text.split(/\r?\n/).map((line) => line.trim()).find((line) => line && !line.startsWith("#"));
      const version = firstLine ? firstNumberVersion(firstLine) : null;
      if (version) envRequirements.push({ name: runtime, version, evidence: path });
    }
  };
  readConfigVersion(".nvmrc", "node", true);
  readConfigVersion(".node-version", "node", true);
  readConfigVersion(".python-version", "python", true);
  if (pathSet.has("runtime.txt")) {
    const text = repo.texts.get("runtime.txt");
    const version = text ? firstNumberVersion(text) : null;
    if (version) envRequirements.push({ name: "python", version, evidence: "runtime.txt" });
  }

  const depNames = new Set(deps.map((dep) => normalizeDepName(dep.name, dep.ecosystem)));

  const frameworks: Array<{ name: string; evidence: string[] }> = [];
  for (const framework of FRAMEWORKS) {
    const evidence: string[] = [];
    for (const dep of framework.deps) {
      let matching: DependencyFact | undefined;
      if (framework.id === "spring") {
        matching = deps.find((item) => normalizeDepName(item.name, item.ecosystem).startsWith(dep));
      } else {
        matching = deps.find((item) => normalizeDepName(item.name, item.ecosystem) === dep);
      }
      if (matching) {
        evidence.push(`dependency '${dep}' in ${matching.manifest}`);
        break;
      }
    }
    const configMatch = matchConfigPattern(paths, framework.configPatterns);
    if (configMatch) evidence.push(`config file '${configMatch}'`);
    if (framework.contentMarkers) {
      for (const marker of framework.contentMarkers) {
        for (const [filePath, text] of repo.texts.entries()) {
          if (marker.fileName.test(basename(filePath)) && text.includes(marker.includes)) {
            evidence.push(`configuration section in ${filePath}`);
            break;
          }
        }
      }
    }
    if (framework.sourceExtensions && evidence.length === 0) {
      const sourceMatch = paths.find((path) => framework.sourceExtensions?.includes(extname(path)));
      if (sourceMatch) evidence.push(`source file '${sourceMatch}'`);
    }
    if (evidence.length > 0) frameworks.push({ name: framework.id, evidence: Array.from(new Set(evidence)).slice(0, 6) });
  }

  const buildTools: Array<{ name: string; evidence: string[] }> = [];
  const addBuildTool = (name: string, evidence: string | null): void => {
    if (!evidence) return;
    const existing = buildTools.find((tool) => tool.name === name);
    if (existing) {
      if (!existing.evidence.includes(evidence)) existing.evidence.push(evidence);
    } else {
      buildTools.push({ name, evidence: [evidence] });
    }
  };
  for (const path of paths) {
    const base = basename(path).toLowerCase();
    if (base === "makefile" || base === "gnumakefile") addBuildTool("make", path);
    else if (base === "cmakelists.txt") addBuildTool("cmake", path);
    else if (base === "dockerfile" || base.startsWith("dockerfile.")) addBuildTool("docker", path);
    else if (base === "docker-compose.yml" || base === "docker-compose.yaml" || base === "compose.yml" || base === "compose.yaml") addBuildTool("docker compose", path);
    else if (base === "build.gradle" || base === "build.gradle.kts") addBuildTool("gradle", path);
    else if (base === "pom.xml") addBuildTool("maven", path);
    else if (base === "justfile") addBuildTool("just", path);
    else if (base === "taskfile.yml") addBuildTool("task", path);
    else if (base.endsWith(".csproj") || base.endsWith(".sln")) addBuildTool("dotnet", path);
    else if (base === "turbo.json") addBuildTool("turbo", path);
    else if (base === "nx.json") addBuildTool("nx", path);
  }
  for (const [toolName, depCandidates] of [
    ["vite", ["vite"]],
    ["webpack", ["webpack"]],
    ["tsc", ["typescript"]],
    ["next", ["next"]],
    ["vite", ["vite"]],
    ["turbo", ["turbo"]],
    ["nx", ["nx"]],
    ["rustc", ["cargo"]],
  ] as Array<[string, string[]]>) {
    for (const dep of depCandidates) {
      const matching = deps.find((item) => normalizeDepName(item.name, item.ecosystem) === dep);
      if (matching) addBuildTool(toolName, `dependency '${dep}'`);
    }
  }
  for (const manifest of manifests) {
    if (manifest.ecosystem === "rust") addBuildTool("cargo", manifest.path);
    if (manifest.ecosystem === "go") addBuildTool("go", manifest.path);
  }

  const languageCounts = new Map<string, number>();
  for (const file of repo.files) {
    if (file.kind !== "source" && file.kind !== "test") continue;
    const language = LANGUAGE_BY_EXT[extname(file.path)];
    if (language) languageCounts.set(language, (languageCounts.get(language) ?? 0) + 1);
  }
  const languages = Array.from(languageCounts.entries())
    .map(([name, files]) => ({ name, files }))
    .sort((a, b) => b.files - a.files || a.name.localeCompare(b.name));

  const ecosystemSet = new Set<string>();
  for (const manifest of manifests) {
    if (manifest.ecosystem !== "other" && manifest.ecosystem !== "unknown") ecosystemSet.add(manifest.ecosystem);
  }
  for (const language of languages) {
    if (language.name === "TypeScript" || language.name === "JavaScript" || language.name === "Vue" || language.name === "Svelte" || language.name === "Astro") {
      ecosystemSet.add("javascript");
    }
    if (language.name === "Python") ecosystemSet.add("python");
    if (language.name === "Rust") ecosystemSet.add("rust");
    if (language.name === "Go") ecosystemSet.add("go");
    if (language.name === "Ruby") ecosystemSet.add("ruby");
    if (language.name === "PHP") ecosystemSet.add("php");
    if (language.name === "Java" || language.name === "Kotlin") ecosystemSet.add("java");
    if (language.name === "C#" || language.name === "F#") ecosystemSet.add("dotnet");
  }

  const topDirCounts = new Map<string, number>();
  for (const file of repo.files) {
    if (file.kind !== "source" && file.kind !== "test") continue;
    const dir = dirname(file.path);
    const top = dir === "" ? "." : file.path.split("/")[0] ?? ".";
    topDirCounts.set(top, (topDirCounts.get(top) ?? 0) + 1);
  }
  const sourceDirs = Array.from(topDirCounts.entries())
    .map(([path, files]) => ({ path, files }))
    .sort((a, b) => b.files - a.files || a.path.localeCompare(b.path));

  const topLevelEntries = Array.from(new Set(repo.files.map((file) => file.path.split("/")[0] ?? file.path))).sort();

  const packageManagers = Array.from(pmEvidence.entries())
    .map(([name, evidence]) => ({ name, evidence: Array.from(evidence).sort() }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // De-duplicate env requirements.
  const seenEnv = new Set<string>();
  const envDeduped = envRequirements.filter((env) => {
    const key = `${env.name}|${env.version ?? ""}|${env.evidence}`;
    if (seenEnv.has(key)) return false;
    seenEnv.add(key);
    return true;
  });

  return {
    rootName: repo.rootName,
    fileCount: repo.files.length,
    totalBytes: repo.files.reduce((sum, file) => sum + file.size, 0),
    ecosystems: Array.from(ecosystemSet).sort(),
    languages,
    packageManagers,
    frameworks,
    buildTools,
    manifests,
    configFiles,
    lockfiles,
    sourceDirs,
    envRequirements: envDeduped,
    dependencies: deps,
    scripts,
    topLevelEntries,
  };
}

export function matchConfigPattern(paths: string[], patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    for (const path of paths) {
      pattern.lastIndex = 0;
      if (pattern.test(path) || pattern.test(basename(path))) return path;
    }
  }
  return null;
}

export function makeAnalysisContext(repo: IngestedRepository, facts: RepoFacts): AnalysisContext {
  const depNames = buildDepSet(facts);
  const scriptsByManifest = new Map<string, Record<string, string>>();
  for (const manifest of facts.manifests) scriptsByManifest.set(manifest.path, manifest.scripts);
  const paths = repo.files.map((file) => file.path);
  return {
    repo,
    facts,
    depNames,
    scriptsByManifest,
    configContent: (filePattern: RegExp, includes: string): boolean => {
      for (const [filePath, text] of repo.texts.entries()) {
        if (filePattern.test(basename(filePath)) && text.includes(includes)) return true;
      }
      return false;
    },
    pathMatches: (pattern: RegExp): string | null => {
      for (const path of paths) {
        pattern.lastIndex = 0;
        if (pattern.test(path) || pattern.test(basename(path))) return path;
      }
      return null;
    },
  };
}

export { isLockfile, dirname, basename, extname };
