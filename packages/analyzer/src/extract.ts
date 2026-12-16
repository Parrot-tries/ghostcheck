import type { Instruction, InstructionCategory, InstructionFileKind, InstructionFileSummary } from "@ghostcheck/shared";
import { normalizeInstructionText, shortHash, splitLines } from "@ghostcheck/core";
import {
  FRAMEWORKS,
  KNOWN_SHELL_TOOLS,
  canonicalPackageManager,
  findFrameworkByInlineToken,
  type FrameworkDef,
} from "./catalog.js";
import { ruleStatementsFromText, type RuleStatement } from "./rules-parse.js";

export interface ExtractFileInput {
  path: string;
  kind: InstructionFileKind;
  content: string;
}

export interface ExtractedFile {
  summary: InstructionFileSummary;
  instructions: Instruction[];
  rules: RuleStatement[];
}

const SHELL_FENCE_LANGS = new Set(["bash", "sh", "shell", "zsh", "console", "terminal", "powershell", "ps1", "ps", "cmd", "bat", "fish"]);
const EXACT_PACKAGE_MANAGERS = new Set(["npm", "pnpm", "yarn", "bun", "pip", "pip3", "poetry", "uv", "cargo", "bundle", "bundler", "composer"]);
const SINGLE_WORD_COMMANDS = new Set([
  "pytest",
  "vitest",
  "jest",
  "tsc",
  "make",
  "gradle",
  "gradlew",
  "mvn",
  "mvnw",
  "bundle",
  "rake",
  "rspec",
  "rubocop",
  "docker",
  "uvicorn",
  "gunicorn",
  "flask",
  "django-admin",
  "alembic",
  "prisma",
  "drizzle-kit",
  "turbo",
  "nx",
  "eslint",
  "prettier",
  "cypress",
  "webpack",
  "dotnet",
  "cmake",
  "composer",
  "playwright",
  "vite",
  "next",
]);
const PATH_FILE_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "mts",
  "cts",
  "json",
  "jsonc",
  "md",
  "mdx",
  "markdown",
  "py",
  "pyi",
  "toml",
  "yaml",
  "yml",
  "txt",
  "rst",
  "css",
  "scss",
  "sass",
  "less",
  "html",
  "htm",
  "sql",
  "sh",
  "bash",
  "ps1",
  "rs",
  "go",
  "rb",
  "php",
  "java",
  "kt",
  "kts",
  "gradle",
  "xml",
  "lock",
  "cfg",
  "ini",
  "conf",
  "env",
  "mdc",
  "vue",
  "svelte",
  "astro",
  "csproj",
  "sln",
  "fs",
  "ex",
  "exs",
  "erb",
  "hbs",
  "ejs",
  "csv",
  "proto",
  "graphql",
  "gql",
  "tf",
  "hcl",
  "svg",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
]);
const KNOWN_DIR_NAMES = new Set([
  "src",
  "app",
  "apps",
  "packages",
  "package",
  "lib",
  "libs",
  "components",
  "config",
  "configs",
  "scripts",
  "script",
  "tests",
  "test",
  "docs",
  "doc",
  "public",
  "assets",
  "static",
  "styles",
  "api",
  "server",
  "client",
  "cmd",
  "internal",
  "pkg",
  "backend",
  "frontend",
  "web",
  "mobile",
  "cli",
  "core",
  "shared",
  "common",
  "utils",
  "util",
  "hooks",
  "store",
  "stores",
  "services",
  "service",
  "models",
  "model",
  "routes",
  "router",
  "controllers",
  "middleware",
  "db",
  "database",
  "migrations",
  "prisma",
  "supabase",
  "infra",
  "deployment",
  "deploy",
  "k8s",
  "helm",
  "terraform",
  "docker",
  "examples",
  "example",
  "fixtures",
  "e2e",
  "integration",
  "unit",
  "benchmark",
  "benches",
  "tools",
  "modules",
  "features",
  "domain",
  "infrastructure",
  "application",
  ".github",
  ".cursor",
  ".husky",
  ".storybook",
  "stories",
  "locales",
  "i18n",
  "templates",
  "data",
  "types",
  "typings",
  "providers",
  "context",
  "contexts",
  "pages",
  "layouts",
  "plugins",
  "workers",
  "jobs",
  "adapters",
  "ports",
  "use-cases",
  "entities",
  "database",
]);
const SPECIAL_PATH_FILES = new Set([
  "Dockerfile",
  "Makefile",
  "makefile",
  "GNUmakefile",
  "Justfile",
  "justfile",
  "Procfile",
  "Gemfile",
  "Rakefile",
  "requirements.txt",
  "pyproject.toml",
  "package.json",
  "Cargo.toml",
  "go.mod",
  "tsconfig.json",
  "README.md",
  "AGENTS.md",
  "CLAUDE.md",
  "LICENSE",
  "Procfile",
]);
const KNOWN_NON_PATH_DOTTED = new Set([
  "node.js",
  "next.js",
  "react.js",
  "vue.js",
  "express.js",
  "nuxt.js",
  "nest.js",
  "three.js",
  "d3.js",
  "chart.js",
  "socket.io",
  "alpine.js",
  "electron.js",
  "angular.js",
  "ember.js",
  "backbone.js",
  "p5.js",
  "vuejs",
  "nextjs",
]);
const URL_OR_EMAIL = /^(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|www\.)|\/\/|@[a-z0-9.-]+\.[a-z]{2,}$/i;

const RUNTIME_PATTERNS: Array<{ runtime: string; regex: RegExp }> = [
  { runtime: "node", regex: /\b(?:Node(?:\.js)?|node(?:\.js)?)\s*(?:version\s*|v)?(>=|>|=|\^|~)?\s*(\d+(?:\.\d+){0,2})(\+)?\b/gi },
  { runtime: "python", regex: /\bPython\s*(?:version\s*|v)?(>=|>|=|\^|~)?\s*(\d+(?:\.\d+){0,2})(\+)?\b/gi },
  { runtime: "python", regex: /\bpython\s*(?:version\s*|v)?(>=|>|=|\^|~)?\s*(\d+(?:\.\d+){0,2})(\+)?\b/g },
  { runtime: "go", regex: /\b(?:Go|golang)\s*(?:version\s*|v)?(>=|>|=|\^|~)?\s*(\d+(?:\.\d+){0,2})(\+)?\b/g },
  { runtime: "rust", regex: /\b(?:Rust|rustc)\s*(?:version\s*|v)?(>=|>|=|\^|~)?\s*(\d+(?:\.\d+){0,2})(\+)?\b/gi },
  { runtime: "java", regex: /\bJava\s*(?:version\s*|v)?(>=|>|=|\^|~)?\s*(\d+(?:\.\d+){0,2})(\+)?\b/gi },
  { runtime: "ruby", regex: /\bRuby\s*(?:version\s*|v)?(>=|>|=|\^|~)?\s*(\d+(?:\.\d+){0,2})(\+)?\b/gi },
  { runtime: "php", regex: /\bPHP\s*(?:version\s*|v)?(>=|>|=|\^|~)?\s*(\d+(?:\.\d+){0,2})(\+)?\b/gi },
  { runtime: "deno", regex: /\bDeno\s*(?:version\s*|v)?(>=|>|=|\^|~)?\s*(\d+(?:\.\d+){0,2})(\+)?\b/gi },
  { runtime: "bun", regex: /\bBun\s*(?:version\s*|v)?(>=|>|=|\^|~)?\s*(\d+(?:\.\d+){0,2})(\+)?\b/gi },
];

export function normalizeVersion(version: string): string {
  const parts = version.split(".").map((part) => Number.parseInt(part, 10) || 0);
  while (parts.length < 3) parts.push(0);
  return parts.slice(0, 3).join(".");
}

export function compareVersions(a: string, b: string): number {
  const left = normalizeVersion(a).split(".").map(Number);
  const right = normalizeVersion(b).split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function stripListMarkers(line: string): string {
  let output = line.trim();
  for (let i = 0; i < 4; i += 1) {
    const next = output
      .replace(/^>\s?/, "")
      .replace(/^[-*+]\s+/, "")
      .replace(/^\d+[.)]\s+/, "")
      .replace(/^\[[ xX]\]\s+/, "")
      .trimStart();
    if (next === output) break;
    output = next;
  }
  return output;
}

function stripHtmlComments(line: string): { text: string; startsComment: boolean; endsComment: boolean } {
  const startsComment = line.includes("<!--");
  const endsComment = line.includes("-->");
  const text = line.replace(/<!--.*?-->/g, " ").replace(/<!--.*$/g, " ").replace(/^.*-->/g, " ");
  return { text, startsComment, endsComment };
}

function looksLikeUrlOrEmail(token: string): boolean {
  return URL_OR_EMAIL.test(token);
}

export function isLikelyPathToken(rawToken: string): boolean {
  let token = rawToken.trim().replace(/^[("'`[{]+/, "").replace(/[)"'`,;:!?]+$/, "");
  if (!token || /\s/.test(token)) return false;
  if (token.endsWith(".") && !token.endsWith("..")) token = token.slice(0, -1);
  if (!token || token === "." || token === ".." || token === "./" || token === "../") return false;
  if (looksLikeUrlOrEmail(token)) return false;
  if (/[<>{}[\]$|\\^~]/.test(token)) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(token) && !/^[A-Za-z]:[\\/]/.test(token)) return false;
  if (/^[A-Za-z]:[\\/]/.test(token)) return false;
  if (token.startsWith("-") || token.startsWith("@") || token.startsWith("#")) return false;
  const lower = token.toLowerCase();
  if (KNOWN_NON_PATH_DOTTED.has(lower)) return false;
  if (findFrameworkByInlineToken(lower) && !token.includes("/")) return false;
  if (token.startsWith("/")) return false;
  if (token.endsWith("/")) {
    const base = token.replace(/\/+$/, "");
    if (!base || base === "." || base === "..") return false;
    if (base.startsWith("./") || base.startsWith("../")) return true;
    const first = base.split("/")[0] ?? "";
    return KNOWN_DIR_NAMES.has(first) || base.split("/").length > 1;
  }
  if (token.startsWith("./") || token.startsWith("../")) return token.length > 2;
  if (token.includes("*")) {
    return token.includes("/") || /\.[A-Za-z0-9]+$/.test(token);
  }
  if (token.includes("/")) {
    const segments = token.split("/").filter(Boolean);
    if (segments.length < 2) return false;
    const last = segments[segments.length - 1] ?? "";
    const ext = last.includes(".") ? (last.split(".").pop() ?? "").toLowerCase() : "";
    if (ext && PATH_FILE_EXTENSIONS.has(ext)) return true;
    if (SPECIAL_PATH_FILES.has(last)) return true;
    if (KNOWN_DIR_NAMES.has(segments[0] ?? "")) return true;
    if (segments[0] === "." || segments[0] === "..") return true;
    return false;
  }
  if (SPECIAL_PATH_FILES.has(token)) return true;
  if (/^\.env(?:\.[A-Za-z0-9_-]+)?$/.test(token)) return true;
  const dot = token.lastIndexOf(".");
  if (dot > 0 && dot < token.length - 1) {
    const ext = token.slice(dot + 1).toLowerCase();
    if (PATH_FILE_EXTENSIONS.has(ext)) {
      // Avoid treating version-like strings (v1.2) or dotted framework names as files.
      const before = token.slice(0, dot);
      if (/^v?\d+$/.test(before)) return false;
      return true;
    }
  }
  return false;
}

function shellFirstWord(command: string): { first: string; rest: string[] } {
  let text = command.trim().replace(/^\$\s+/, "").replace(/^>\s+/, "");
  const rawTokens = text.split(/\s+/).filter(Boolean);
  if (rawTokens[0] === "sudo" && rawTokens.length > 1) rawTokens.shift();
  while (rawTokens.length > 1 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(rawTokens[0] ?? "")) rawTokens.shift();
  const firstRaw = rawTokens[0] ?? "";
  let first = firstRaw.replace(/^["']|["']$/g, "");
  first = first.replace(/^\.\//, "").replace(/\.(exe|cmd|bat)$/i, "").toLowerCase();
  if (first === "docker-compose") first = "docker";
  if (first === "gradlew" || first === "gradlew.bat") first = "gradle";
  if (first === "mvnw") first = "mvn";
  text = rawTokens.slice(1).join(" ");
  return { first, rest: text ? text.split(/\s+/) : [] };
}

export function looksLikeShellCommand(token: string): boolean {
  const trimmed = token.trim().replace(/^\$\s+/, "").replace(/^>\s+/, "");
  if (!trimmed || /[\n\r]/.test(trimmed)) return false;
  if (!/^[A-Za-z0-9_.@/-]+(?:\s|$)/.test(trimmed)) return false;
  const { first, rest } = shellFirstWord(trimmed);
  if (!KNOWN_SHELL_TOOLS.has(first)) return false;
  if (rest.length > 0) return true;
  if (EXACT_PACKAGE_MANAGERS.has(first)) return false;
  return SINGLE_WORD_COMMANDS.has(first);
}

function classifyCommandKind(command: string): InstructionCategory {
  const lower = command.toLowerCase();
  if (
    /(^|\s)(test|tests|spec|specs|e2e|jest|vitest|pytest|rspec|phpunit)(\s|$)/.test(lower) ||
    /\b(playwright\s+(test|open)|cypress\s+(run|open)|go\s+test|cargo\s+test|dotnet\s+test|mvn\s+test|gradle\s+test|npm\s+t|yarn\s+t|pnpm\s+t|bun\s+test)\b/.test(lower)
  ) {
    return "test";
  }
  if (
    /(^|\s)(build|compile|bundle)(\s|$)/.test(lower) ||
    /\b(tsc\b|webpack\b|next\s+build|vite\s+build|cargo\s+build|go\s+build|dotnet\s+build|gradle\s+build|mvn\s+(package|install|compile)|docker\s+build|make\b)/.test(lower)
  ) {
    return "build";
  }
  return "command";
}

function dependencyFromInstallCommand(command: string): Array<{ ecosystem: string; packageName: string }> {
  const { first, rest } = shellFirstWord(command);
  const args = [...rest];
  const results: Array<{ ecosystem: string; packageName: string }> = [];
  const cleanJsPackage = (token: string): string | null => {
    if (!token || token.startsWith("-") || token.startsWith(".") || token.startsWith("/") || token.includes("://")) return null;
    if (token.startsWith("@")) {
      const slash = token.indexOf("/");
      if (slash <= 1) return null;
      const at = token.indexOf("@", slash + 1);
      return at > 0 ? token.slice(0, at) : token;
    }
    const at = token.indexOf("@");
    return at > 0 ? token.slice(0, at) : token;
  };
  const cleanPythonPackage = (token: string): string | null => {
    if (!token || token.startsWith("-") || token === "." || token.includes("/")) return null;
    const name = token.split(/[=<>!~;[]/)[0] ?? "";
    const cleaned = name.trim();
    return cleaned && /^[A-Za-z0-9_.-]+$/.test(cleaned) ? cleaned : null;
  };
  const collect = (tokens: string[], ecosystem: string, cleaner: (token: string) => string | null, skipNextAfterFlags: string[] = []): void => {
    let skipNext = false;
    for (const token of tokens) {
      if (skipNext) {
        skipNext = false;
        continue;
      }
      if (token.startsWith("-")) {
        if (skipNextAfterFlags.includes(token)) skipNext = true;
        continue;
      }
      const pkg = cleaner(token);
      if (pkg) results.push({ ecosystem, packageName: pkg });
    }
  };

  if (["npm", "pnpm", "bun", "yarn"].includes(first)) {
    const sub = args[0];
    if (sub === "add" || sub === "install" || sub === "i") {
      collect(args.slice(1), "javascript", cleanJsPackage);
    } else if (sub === "global" && (args[1] === "add" || args[1] === "install")) {
      collect(args.slice(2), "javascript", cleanJsPackage);
    }
  } else if (first === "pip" || first === "pip3") {
    if (args[0] === "install") collect(args.slice(1), "python", cleanPythonPackage, ["-r", "--requirement", "-c", "--constraint"]);
  } else if (first === "uv") {
    if (args[0] === "pip" && args[1] === "install") collect(args.slice(2), "python", cleanPythonPackage, ["-r", "--requirement"]);
    else if (args[0] === "add") collect(args.slice(1), "python", cleanPythonPackage);
  } else if (first === "poetry") {
    if (args[0] === "add") collect(args.slice(1), "python", cleanPythonPackage);
  } else if (first === "cargo") {
    if (args[0] === "add") collect(args.slice(1), "rust", cleanJsPackage, ["--features", "-F", "--path", "--git", "--branch", "--tag", "--rev"]);
  } else if (first === "go") {
    if (args[0] === "get") {
      for (const token of args.slice(1)) {
        if (token.startsWith("-") || token.startsWith(".")) continue;
        const at = token.indexOf("@");
        results.push({ ecosystem: "go", packageName: at > 0 ? token.slice(0, at) : token });
      }
    }
  } else if (first === "bundle" || first === "bundler") {
    if (args[0] === "add") collect(args.slice(1), "ruby", cleanPythonPackage);
  } else if (first === "composer") {
    if (args[0] === "require") collect(args.slice(1), "php", cleanPythonPackage);
  }
  return results;
}

function cleanProseCommand(capture: string): string {
  let command = capture.trim();
  command = command.replace(/^["'`]+|["'`]+$/g, "");
  command = command.replace(/[.,;:]+$/g, "");
  const cut = command.search(/\s+(?:to|for|before|after|in order|so that|then|because)\b/i);
  if (cut > 0) command = command.slice(0, cut).trim();
  command = command.replace(/[.,;:!?]+$/g, "");
  return command;
}

export function extractInstructionFile(input: ExtractFileInput): ExtractedFile {
  const normalized = input.content.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = normalized === "" ? [] : splitLines(normalized);
  // A trailing newline produces one empty sentinel line; keep line numbers 1-based and exact.
  const lines = rawLines.length > 0 && rawLines[rawLines.length - 1] === "" ? rawLines.slice(0, -1) : rawLines;
  const instructions: Instruction[] = [];
  const rules: RuleStatement[] = [];
  const seenIds = new Map<string, number>();
  let currentHeading: string | null = null;

  const addInstruction = (
    category: InstructionCategory,
    lineStart: number,
    lineEnd: number,
    originalText: string,
    value: string,
    extractionConfidence: number,
    options: { key?: string; data?: Record<string, string | number | boolean> } = {},
  ): void => {
    const base = shortHash([input.path, String(lineStart), String(lineEnd), category, value, options.key ?? "", JSON.stringify(options.data ?? {})].join("|"), 10);
    const count = (seenIds.get(base) ?? 0) + 1;
    seenIds.set(base, count);
    const id = count === 1 ? `ins-${base}` : `ins-${base}-${count}`;
    const instruction: Instruction = {
      id,
      filePath: input.path,
      lineStart,
      lineEnd,
      originalText: originalText.slice(0, 2000),
      category,
      extractionConfidence,
      value: value.slice(0, 1000),
    };
    if (options.key) instruction.key = options.key;
    if (options.data) instruction.data = options.data;
    instructions.push(instruction);
  };

  const addCommand = (commandText: string, lineStart: number, lineEnd: number, originalText: string, via: string): void => {
    const command = commandText.trim().replace(/^\$\s+/, "").replace(/^>\s+/, "").trim();
    if (!command) return;
    const category = classifyCommandKind(command);
    addInstruction(category, lineStart, lineEnd, originalText, command, via === "fence" ? 0.92 : 0.86, {
      data: { via },
    });
    for (const dep of dependencyFromInstallCommand(command)) {
      addInstruction("dependency", lineStart, lineEnd, originalText, dep.packageName, 0.7, {
        key: dep.ecosystem,
        data: { via: "install-command", ecosystem: dep.ecosystem, packageName: dep.packageName },
      });
    }
  };

  const commandTokensFromFence = (fenceLines: string[], startLine: number): void => {
    let index = 0;
    while (index < fenceLines.length) {
      const raw = (fenceLines[index] ?? "").replace(/\r$/, "");
      const trimmed = raw.trim().replace(/^\$\s+/, "").replace(/^>\s+/, "");
      if (!trimmed || trimmed.startsWith("#")) {
        index += 1;
        continue;
      }
      const rangeStart = startLine + index;
      const parts: string[] = [];
      let current = trimmed;
      let consumed = 0;
      while (current.endsWith("\\") && index + consumed + 1 < fenceLines.length) {
        parts.push(current.slice(0, -1).trimEnd());
        consumed += 1;
        current = (fenceLines[index + consumed] ?? "").trim();
      }
      parts.push(current);
      const combined = parts.join(" ").replace(/\s+/g, " ").trim();
      if (combined) {
        addCommand(combined, rangeStart, rangeStart + consumed, combined, "fence");
      }
      index += consumed + 1;
    }
  };

  let inFence = false;
  let fenceLang = "";
  let fenceStart = 0;
  let fenceLines: string[] = [];
  let inHtmlComment = false;

  const flushFence = (): void => {
    const lang = fenceLang.toLowerCase().split(/\s+/)[0] ?? "";
    const isShell = lang === "" || SHELL_FENCE_LANGS.has(lang);
    if (isShell) {
      commandTokensFromFence(fenceLines, fenceStart);
    } else {
      for (let i = 0; i < fenceLines.length; i += 1) {
        const text = (fenceLines[i] ?? "").trim();
        if (!text) continue;
        const lineNo = fenceStart + i;
        addInstruction("unclassified", lineNo, lineNo, text, text.slice(0, 500), 0.2, {
          data: { via: "code-fence", language: lang },
        });
      }
    }
    fenceLines = [];
    fenceLang = "";
  };

  const processInlineLine = (rawLine: string, lineNo: number): void => {
    const originalText = rawLine.trim();
    if (!originalText) return;
    const startsWithComment = originalText.startsWith("<!--");
    if (inHtmlComment) {
      if (originalText.includes("-->")) {
        inHtmlComment = false;
        const after = originalText.slice(originalText.indexOf("-->") + 3).trim();
        if (!after) return;
      } else {
        return;
      }
    }
    if (startsWithComment && !originalText.includes("-->")) {
      inHtmlComment = true;
      return;
    }
    const cleaned = stripListMarkers(originalText);
    if (!cleaned) return;
    const htmlStrip = stripHtmlComments(cleaned);
    const text = htmlStrip.text.trim();
    if (!text) return;

    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(text);
    if (heading) {
      currentHeading = (heading[2] ?? "").replace(/[`*_]/g, "").trim().slice(0, 160) || null;
      return;
    }
    if (/^[-*_=]{3,}$/.test(text)) return;
    if (/^\|?[\s:|-]+\|?$/.test(text) && text.includes("-") && text.includes("|")) return;
    if (/^!\[[^\]]*\]\([^)]*\)\s*$/.test(text) || /^\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)\s*$/.test(text)) return;
    if (/^<\/?[A-Za-z][^>]*>\s*$/.test(text)) return;

    void currentHeading;
    const beforeCount = instructions.length;

    // Collect inline code spans and mask them for prose scanning.
    const spans: Array<{ token: string; start: number; end: number }> = [];
    const inlineRegex = /`([^`\n]+)`/g;
    let match: RegExpExecArray | null;
    while ((match = inlineRegex.exec(text)) !== null) {
      const token = (match[1] ?? "").trim();
      spans.push({ token, start: match.index, end: match.index + match[0].length });
    }
    let masked = text;
    for (const span of spans) {
      masked = masked.slice(0, span.start) + " ".repeat(span.end - span.start) + masked.slice(span.end);
    }

    const lineCommands: Array<{ start: number; end: number }> = [];
    for (const span of spans) {
      const token = span.token;
      if (!token || looksLikeUrlOrEmail(token)) continue;
      let commandCandidate = token.replace(/^\$\s+/, "").replace(/^>\s+/, "").trim();

      const exactLower = token.toLowerCase().replace(/`/g, "");
      const frameworkExact = findFrameworkByInlineToken(exactLower);
      if (frameworkExact && !/\s/.test(token)) {
        addInstruction("framework", lineNo, lineNo, originalText, frameworkExact.label, 0.78, {
          key: frameworkExact.id,
          data: { via: "inline-code", evidenceKind: "inline" },
        });
        continue;
      }
      if (EXACT_PACKAGE_MANAGERS.has(exactLower)) {
        const canonical = canonicalPackageManager(exactLower);
        addInstruction("package_manager", lineNo, lineNo, originalText, canonical, 0.8, {
          key: canonical,
          data: { via: "inline-code", negated: false },
        });
        continue;
      }
      if (looksLikeShellCommand(commandCandidate)) {
        addCommand(commandCandidate, lineNo, lineNo, originalText, "inline-code");
        continue;
      }
      if (isLikelyPathToken(token)) {
        addInstruction("path", lineNo, lineNo, originalText, token, 0.72, {
          data: { via: "inline-code" },
        });
        continue;
      }
      if (/^[A-Z][A-Z0-9_]{2,}$/.test(token) && !/^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS|TODO|FIXME|NOTE|WARN|ERROR|INFO|TRUE|FALSE|NULL)$/.test(token)) {
        addInstruction("environment", lineNo, lineNo, originalText, token, 0.55, {
          key: token,
          data: { via: "inline-code", kind: "env-var", name: token },
        });
        continue;
      }
      void commandCandidate;
    }

    // Prose command cues: "run npm test", "execute pytest -q", ...
    const proseCommandRegex =
      /\b(?:run|execute|invoke)\s+(?:the\s+)?(?:following\s+)?(?:command\s+)?((?:npm|pnpm|yarn|bun|npx|node|python3?|pip3?|poetry|uv|pytest|cargo|go|bundle|rake|rspec|composer|mvn|gradle|gradlew|make|docker(?:-compose)?|next|tsc|vitest|jest|playwright|cypress|deno|dotnet)\b[^,;.\n]*)/gi;
    while ((match = proseCommandRegex.exec(masked)) !== null) {
      const candidate = cleanProseCommand(match[1] ?? "");
      if (!candidate) continue;
      if (!looksLikeShellCommand(candidate)) continue;
      lineCommands.push({ start: match.index, end: match.index + match[0].length });
      addCommand(candidate, lineNo, lineNo, originalText, "prose");
    }

    // Line-start bare commands (bullets such as "- npm test" without code formatting).
    const lineStartMatch = /^(npm|pnpm|yarn|npx|pytest|cargo|poetry|pip3?|uv|playwright|cypress|vitest|jest|webpack|tsc|mvn|gradlew|dotnet|composer|bundle)\b(.*)$/.exec(masked.trim());
    if (lineStartMatch) {
      const remainder = (lineStartMatch[2] ?? "").trim();
      const secondWord = remainder.split(/\s+/)[0] ?? "";
      if (remainder && !/^(is|are|was|were|has|have|can|will|should|must|to|for|of|and|or|the|a|an|that|which)$/i.test(secondWord)) {
        const candidate = `${lineStartMatch[1]} ${remainder}`.replace(/[.,;:]+$/g, "").trim();
        if (looksLikeShellCommand(candidate)) {
          addCommand(candidate, lineNo, lineNo, originalText, "line-start");
        }
      }
    }

    // Prose path references.
    const prosePathRegex =
      /(?<![\w@/.:-])((?:\.{0,2}\/)?[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.*,-]+)+\/?|[A-Za-z0-9_-]+\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|json|jsonc|md|mdx|py|pyi|toml|ya?ml|txt|rst|css|scss|sass|less|html?|sql|sh|bash|ps1|rs|go|rb|php|java|kt|kts|gradle|xml|lock|cfg|ini|conf|env|mdc|vue|svelte|astro|csproj|sln|csv|proto|graphql|gql|tf|hcl|svg|png|jpe?g|gif|webp|ico)|\.env(?:\.[A-Za-z0-9_-]+)?|\bDockerfile\b|\bMakefile\b)/g;
    while ((match = prosePathRegex.exec(masked)) !== null) {
      const token = (match[1] ?? "").trim();
      if (isLikelyPathToken(token)) {
        addInstruction("path", lineNo, lineNo, originalText, token, 0.62, {
          data: { via: "prose" },
        });
      }
    }

    // Framework mentions in prose.
    for (const framework of FRAMEWORKS) {
      const regex = new RegExp(framework.prosePattern.source, framework.prosePattern.flags.includes("g") ? framework.prosePattern.flags : framework.prosePattern.flags + "g");
      let frameworkMatch: RegExpExecArray | null;
      while ((frameworkMatch = regex.exec(masked)) !== null) {
        const index = frameworkMatch.index;
        const before = masked.slice(Math.max(0, index - 12), index);
        if (/:\/\/\S*$|@\S*$/.test(before)) continue;
        addInstruction("framework", lineNo, lineNo, originalText, framework.label, 0.68, {
          key: framework.id,
          data: { via: "prose", evidenceKind: "prose" },
        });
        break;
      }
    }

    // Package-manager mentions left in prose (not part of an extracted command span).
    const prosePmRegex = /\b(npm|pnpm|yarn|bun|pip3?|poetry|uv|cargo|bundle|bundler|composer|maven|gradle)\b/gi;
    while ((match = prosePmRegex.exec(masked)) !== null) {
      const index = match.index;
      if (lineCommands.some((span) => index >= span.start && index < span.end)) continue;
      const prefix = masked.slice(Math.max(0, index - 60), index);
      const negated = /\b(?:do\s+not|don['’]t|never|avoid|without|instead\s+of|rather\s+than|not|no\s+longer|stop\s+using)\s+(?:(?:to\s+)?use\s+|using\s+)?$/i.test(prefix);
      const canonical = canonicalPackageManager(match[1] ?? "");
      addInstruction("package_manager", lineNo, lineNo, originalText, canonical, negated ? 0.65 : 0.7, {
        key: canonical,
        data: { via: "prose", negated },
      });
    }

    // Environment runtime assumptions.
    for (const { runtime, regex: runtimeRegex } of RUNTIME_PATTERNS) {
      const regex = new RegExp(runtimeRegex.source, runtimeRegex.flags);
      let runtimeMatch: RegExpExecArray | null;
      while ((runtimeMatch = regex.exec(text)) !== null) {
        const operator = runtimeMatch[1] ?? "";
        const version = runtimeMatch[2] ?? "";
        const plus = runtimeMatch[3] ?? "";
        if (!version) continue;
        const normalized = normalizeVersion(version);
        const mode = operator === "=" ? "exact" : operator === ">" ? "min-exclusive" : "min";
        addInstruction("environment", lineNo, lineNo, originalText, `${runtime}@${normalized}`, 0.74, {
          key: runtime,
          data: {
            via: "runtime-version",
            runtime,
            minVersion: normalized,
            rawVersion: version,
            mode,
            rawOperator: operator,
            rawSuffix: plus,
          },
        });
      }
    }

    // Requirement rules (rules parsed from a backtick-free version of the line).
    const plain = text.replace(/`/g, "");
    const parsedRules = ruleStatementsFromText(plain, input.path, lineNo, lineNo, originalText);
    for (const rule of parsedRules) {
      rules.push(rule);
      addInstruction("convention", lineNo, lineNo, originalText, `${rule.domain}:${rule.polarity}:${rule.object}`, 0.8, {
        key: `${rule.domain}:${rule.polarity}:${rule.object}`,
        data: {
          via: "rule",
          ruleDomain: rule.domain,
          ruleObject: rule.object,
          rulePolarity: rule.polarity,
        },
      });
    }

    if (instructions.length > beforeCount) return;

    // Fallback classification for statements that did not yield a specific artifact.
    const plainLower = plain.toLowerCase();
    const snippet = plain.trim().slice(0, 500);
    if (!snippet) return;
    if (/\b(architecture|monorepo|microservices?|entry point|directory structure|folder structure|workspace|workspaces|layered|dependency injection|data flow|module boundar(?:y|ies)|single source of truth)\b/i.test(plain)) {
      addInstruction("architecture", lineNo, lineNo, originalText, snippet, 0.45, { data: { via: "prose" } });
      return;
    }
    if (/\b(tests?|testing|test suite|specs?|coverage)\b/i.test(plain)) {
      addInstruction("test", lineNo, lineNo, originalText, snippet, 0.35, { data: { via: "prose" } });
      return;
    }
    if (/\b(build|builds|building|compile|compilation|bundle|bundling|deploy|deployment|release)\b/i.test(plain)) {
      addInstruction("build", lineNo, lineNo, originalText, snippet, 0.35, { data: { via: "prose" } });
      return;
    }
    if (/\b(must|should|shall|never|always|do not|don['’]t|avoid|prefer|require[sd]?|convention|style|format|lint(?:ing)?|indent(?:ation)?|quotes?|semicolons?|naming|camelCase|PascalCase|snake_case|kebab-case|tabs?|spaces?|use|using)\b/i.test(plainLower)) {
      addInstruction("convention", lineNo, lineNo, originalText, snippet, 0.42, { data: { via: "prose" } });
      return;
    }
    addInstruction("unclassified", lineNo, lineNo, originalText, snippet, 0.2, { data: { via: "prose" } });
  };

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? "";
    const lineNo = index + 1;
    const fence = /^\s*(```+|~~~+)\s*([\w+-]*)/.exec(raw);
    if (fence) {
      if (!inFence) {
        inFence = true;
        fenceLang = fence[2] ?? "";
        fenceStart = lineNo + 1;
        fenceLines = [];
      } else {
        flushFence();
        inFence = false;
      }
      continue;
    }
    if (inFence) {
      fenceLines.push(raw);
    } else {
      processInlineLine(raw, lineNo);
    }
  }
  if (inFence) flushFence();

  let title: string | null = null;
  for (const raw of lines) {
    const headingMatch = /^\s*#\s+(.+?)\s*#*\s*$/.exec(raw);
    if (headingMatch) {
      title = (headingMatch[1] ?? "").replace(/[`*_]/g, "").trim().slice(0, 160);
      break;
    }
  }
  if (!title) {
    const base = input.path.split("/").pop() ?? input.path;
    title = base.replace(/\.[^.]+$/, "");
  }
  const summary: InstructionFileSummary = {
    path: input.path,
    kind: input.kind,
    title,
    lines: lines.length,
    bytes: Buffer.byteLength(input.content, "utf8"),
  };
  return { summary, instructions, rules };
}

export function normalizeForDuplicate(category: InstructionCategory, value: string, key?: string): string {
  if (category === "command" || category === "build" || category === "test") {
    return normalizeInstructionText(value);
  }
  if (category === "package_manager") return (key ?? value).toLowerCase();
  return normalizeInstructionText(key ? `${key}:${value}` : value);
}

export type { FrameworkDef };
