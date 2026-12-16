import type { FileKind, InstructionFileKind } from "@ghostcheck/shared";

const SOURCE_EXTENSIONS: ReadonlySet<string> = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".pyi",
  ".rs",
  ".go",
  ".rb",
  ".php",
  ".java",
  ".kt",
  ".kts",
  ".cs",
  ".c",
  ".h",
  ".cc",
  ".cpp",
  ".hpp",
  ".swift",
  ".m",
  ".mm",
  ".scala",
  ".ex",
  ".exs",
  ".lua",
  ".r",
  ".R",
  ".dart",
  ".vue",
  ".svelte",
  ".astro",
  ".sql",
  ".sh",
  ".bash",
  ".ps1",
  ".zsh",
  ".fs",
  ".fsx",
  ".clj",
  ".elm",
  ".hs",
  ".zig",
  ".nim",
]);

export const LOCKFILE_NAMES: ReadonlySet<string> = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
  "Cargo.lock",
  "poetry.lock",
  "uv.lock",
  "Pipfile.lock",
  "go.sum",
  "Gemfile.lock",
  "composer.lock",
  "gradle.lockfile",
  "packages.lock.json",
  "mix.lock",
  "pubspec.lock",
  "Podfile.lock",
  "flake.lock",
]);

const MANIFEST_BASENAMES: ReadonlySet<string> = new Set([
  "package.json",
  "pyproject.toml",
  "Pipfile",
  "Cargo.toml",
  "go.mod",
  "Gemfile",
  "composer.json",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "Makefile",
  "makefile",
  "GNUmakefile",
  "Dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yml",
  "compose.yaml",
  "environment.yml",
  "environment.yaml",
  "mix.exs",
  "pubspec.yaml",
  "setup.py",
  "setup.cfg",
  "CMakeLists.txt",
  "Justfile",
  "justfile",
  "Taskfile.yml",
  "Procfile",
]);

const CONFIG_BASENAMES: ReadonlySet<string> = new Set([
  "tsconfig.json",
  "jsconfig.json",
  "turbo.json",
  "nx.json",
  "lerna.json",
  "pnpm-workspace.yaml",
  "vercel.json",
  "netlify.toml",
  "fly.toml",
  "render.yaml",
  "railway.json",
  "components.json",
  "drizzle.config.ts",
  "prisma.config.ts",
  "alembic.ini",
  "celeryconfig.py",
  "ruff.toml",
  "mypy.ini",
  "pytest.ini",
  "tox.ini",
  "setup.cfg",
  ".nvmrc",
  ".node-version",
  ".python-version",
  "runtime.txt",
  ".tool-versions",
  ".npmrc",
  ".yarnrc",
  ".yarnrc.yml",
  ".babelrc",
  ".babelrc.json",
  ".eslintrc",
  ".eslintrc.json",
  ".eslintrc.js",
  ".eslintrc.cjs",
  ".prettierrc",
  ".prettierrc.json",
  ".prettierignore",
  "requirements.txt",
  "requirements-dev.txt",
  "dev-requirements.txt",
  "Dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yml",
  "compose.yaml",
  "Makefile",
]);

const CONFIG_PREFIX_PATTERNS: readonly RegExp[] = [
  /^(next|vite|vitest|webpack|rollup|esbuild|rspack|eslint|prettier|jest|playwright|cypress|tailwind|postcss|babel|storybook|svelte|astro|nuxt|remix|angular|karma|wdio|ava|tsup|tsdown|unbuild|drizzle|prisma|electron|forge|release)\.config\.[cm]?[jt]sx?$/i,
  /^tsconfig\.[^/]+\.json$/i,
  /^\.env(\.[^/]+)?$/i,
  /^(requirements|constraints)([-_.][^/]+)?\.txt$/i,
  /^\.eslintrc\.[^/]+$/i,
  /^\.prettierrc\.[^/]+$/i,
];

const DOC_EXTENSIONS: ReadonlySet<string> = new Set([".md", ".mdx", ".markdown", ".rst", ".adoc"]);

export function basename(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}

export function dirname(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

export function extname(path: string): string {
  const base = basename(path);
  const index = base.lastIndexOf(".");
  return index <= 0 ? "" : base.slice(index).toLowerCase();
}

function isRootFile(path: string): boolean {
  return !path.includes("/");
}

export function classifyInstructionFile(relPath: string): InstructionFileKind | null {
  const path = relPath.toLowerCase();
  const base = basename(path);
  const dir = dirname(path);
  if (
    base === "agents.md" ||
    base === "claude.md" ||
    base === "gemini.md" ||
    base === ".cursorrules" ||
    base === ".windsurfrules" ||
    base === ".clinerules" ||
    (base === "copilot-instructions.md" && dir === ".github") ||
    (dir.startsWith(".cursor/rules/") && (base.endsWith(".mdc") || base.endsWith(".md"))) ||
    (dir.startsWith(".github/instructions/") && base.endsWith(".md"))
  ) {
    return "agent_instructions";
  }
  if (base === "contributing.md" || base === "contributing.mdx") return "contributing";
  if (isRootFile(path)) {
    if (base === "readme.md" || base === "readme.mdx" || base === "readme.markdown" || base === "readme.txt" || base === "readme") {
      return "readme";
    }
  }
  if ((dir === "docs" || dir.startsWith("docs/") || dir === "documentation" || dir.startsWith("documentation/")) && DOC_EXTENSIONS.has(extname(path))) {
    return "project_docs";
  }
  return null;
}

export function instructionPriority(kind: InstructionFileKind): number {
  switch (kind) {
    case "agent_instructions":
      return 0;
    case "contributing":
      return 1;
    case "readme":
      return 2;
    case "project_docs":
      return 3;
  }
}

export function isLockfile(relPath: string): boolean {
  return LOCKFILE_NAMES.has(basename(relPath));
}

export function isManifestFile(relPath: string): boolean {
  const base = basename(relPath);
  if (MANIFEST_BASENAMES.has(base)) return true;
  if (base === "pyproject.toml" || base === "Pipfile" || base === "Cargo.toml" || base === "go.mod") return true;
  if (/\.csproj$/i.test(base) || /\.fsproj$/i.test(base) || /^requirements([-_.].*)?\.txt$/i.test(base)) return true;
  return false;
}

export function isConfigFile(relPath: string): boolean {
  const base = basename(relPath);
  if (CONFIG_BASENAMES.has(base)) return true;
  return CONFIG_PREFIX_PATTERNS.some((pattern) => pattern.test(base));
}

export function isDockerfile(relPath: string): boolean {
  const base = basename(relPath);
  return base === "Dockerfile" || /^Dockerfile\.[^.]+$/.test(base);
}

export function isDocsFile(relPath: string): boolean {
  return DOC_EXTENSIONS.has(extname(relPath)) || /^readme(\.[a-z]+)?$/i.test(basename(relPath));
}

export function isSourceFile(relPath: string): boolean {
  return SOURCE_EXTENSIONS.has(extname(relPath));
}

export function isTestPath(relPath: string): boolean {
  const path = relPath.toLowerCase();
  const base = basename(path);
  const dir = dirname(path);
  if (/(^|\/)(__tests__|tests?|spec|specs|e2e|integration|fixtures)(\/|$)/.test(dir)) return true;
  if (/\.(test|spec|e2e)\.[cm]?[jt]sx?$/.test(base)) return true;
  if (/^test_.*\.py$/.test(base) || /_test\.py$/.test(base) || /_test\.go$/.test(base) || /_test\.rs$/.test(base)) return true;
  return false;
}

export function classifyFile(relPath: string): FileKind {
  if (classifyInstructionFile(relPath)) return "instruction";
  if (isLockfile(relPath)) return "lockfile";
  if (isManifestFile(relPath)) return "manifest";
  if (isConfigFile(relPath)) return "config";
  if (isSourceFile(relPath)) return isTestPath(relPath) ? "test" : "source";
  if (isDocsFile(relPath)) return "docs";
  return "other";
}

export function shouldReadText(kind: FileKind): boolean {
  return kind === "instruction" || kind === "manifest" || kind === "config";
}
