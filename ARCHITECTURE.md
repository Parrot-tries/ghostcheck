# GHOSTCHECK Architecture

## Goals

1. Read a repository as it exists and extract the instructions an AI coding agent is expected to follow.
2. Compare those instructions against repository facts: files, manifests, lockfiles, configuration, package managers, environments, and Git history.
3. Emit findings that carry evidence, a confidence basis, and a concrete suggested correction.
4. Keep verdicts deterministic and reproducible. No model decides whether a repository is "probably fine."
5. Stay local: one process, one SQLite file, no external services.

Non-goals in 0.1.0: hosted multi-user service, GitHub API sync, semantic/LLM judgement, automatic commits, non-instruction code review.

## System view

```
┌─────────────────────────────────────────────┐
│ Next.js web (port 3100)                     │
│ landing · onboarding · repos · scans        │
│ findings · instructions · graph · config    │
│ /api/* route handlers                       │
└───────────────┬─────────────────────────────┘
                │ in-process call
┌───────────────▼─────────────────────────────┐
│ @ghostcheck/analyzer                        │
│ ingest → extract → git → facts → rules      │
│ → graph → report                            │
└───────┬──────────────────┬──────────────────┘
        │                  │
┌───────▼────────┐  ┌──────▼──────────────────┐
│ @ghostcheck/   │  │ @ghostcheck/core        │
│ shared         │  │ SQLite store, config,   │
│ types, rules,  │  │ file walk, ignore, Git, │
│ zod schemas    │  │ ZIP, patch builder      │
└────────────────┘  └─────────────────────────┘
        ▲
┌───────┴────────┐
│ @ghostcheck/cli│  same analyzer, no HTTP
└────────────────┘
```

The web routes call the analyzer directly inside the Node process. Scans run asynchronously in a background async task, progress is written to SQLite, and the UI polls the scan record. The CLI imports the same packages and writes the same report schema.

## Packages

### `packages/shared`

- `types.ts`: `ScanReport`, `Finding`, `Instruction`, `RepoFacts`, `RepositoryGraph`, `RepoRecord`, `ScanRecord`, config, comparison.
- `rules.ts`: the 10 rule definitions (id, family, title, default severity, description) and severity order.
- `schemas.ts`: zod schemas for configuration files and patches.

### `packages/core`

- `storage.ts`: SQLite schema and store. Tables: repositories, scans, reports, findings, instruction_files, review_actions, settings. Uses `node:sqlite` `DatabaseSync`; writes are transactional.
- `files.ts`: file walking, classification (`instruction`, `manifest`, `config`, `lockfile`, `source`, `test`, `docs`, `other`), instruction-file classification (AGENTS.md, CLAUDE.md, GEMINI.md, .cursorrules, .windsurfrules, .clinerules, Copilot instructions, Cursor rules, docs), binary/size gates.
- `ignore.ts`: default ignore list (node_modules, VCS internals, build output, caches, binaries) plus `.gitignore` handling.
- `git.ts`: bounded local Git inspection (`log`, rename/delete detection) via child processes, never a remote fetch.
- `repo.ts`: repository-root detection and name derivation.
- `config.ts`: defaults, bounds, file loading, config merge.
- `zip.ts`: safe archive extraction with entry validation and size/count ceilings.
- `patch.ts`: unified diff generation from accepted automatic corrections against stored instruction snapshots.

### `packages/analyzer`

- `pipeline.ts`: `runScan` orchestrator. Stages: repository ingestion → instruction extraction → Git history → repository facts → deterministic rules → repository graph → report assembly. Each stage records duration and detail; cancellation and deadline checks run between stages.
- `extract.ts`: instruction extraction from Markdown headings, bullet lists, numbered lists, and paragraphs. Classifies commands, build, test, path, framework, package manager, dependency, architecture, environment, convention, unclassified. Keeps line ranges and a bounded original text.
- `facts.ts`: manifests, lockfiles, dependencies, scripts, package managers, frameworks, build tools, source directories, environment requirements, top-level entries.
- `catalog.ts`: framework/tool catalogs used to recognize evidence (Next.js, React, Vue, Nuxt, Svelte, Angular, Express, Fastify, Python tooling, and others).
- `rules.ts` + `rules-parse.ts`: the deterministic rule implementations and the parsers that turn prose into comparable requirements.
- `graph.ts`: repository graph with bounded nodes (450) and edges (900).
- `index.ts`: public analyzer API.

### `apps/web`

Next.js App Router. Server components read from the store; client components handle interactive surfaces (scan launcher, filters, tabs, review actions, config form, graph explorer). API route handlers are thin wrappers over the store and analyzer. Security headers and `poweredByHeader: false` are set in `next.config.mjs`.

### `apps/cli`

Argparse-style command surface over the analyzer and store. `scan`, `compare`, `explain`, `config`, `version`. Stable exit codes. The CLI has no network layer.

## Processing flow

1. **Select**: a local directory path or a ZIP upload.
   - Local: path validated, repository root detected, scan row created, async job launched.
   - ZIP: body limited, PK signature checked, archive extracted with traversal/name/size validation, archive and extraction directory cleaned in `finally`.
2. **Ingest**: walk the tree with ignore rules and ceilings. Binary files, oversized files, symlinks, and unreadable files are skipped and counted. Text is decoded as UTF-8 (with fallback), size-limited.
3. **Extract instructions**: instruction files are prioritized (agent instructions → contributing → README → docs). Each file yields structured instructions with line ranges and rule statements used by contradiction/duplicate analysis. Extraction caps at 5,000 instructions and flags truncation.
4. **Git history** (local scans only): inspect the latest 200 commits for deletions and renames involving instruction, manifest, lockfile, and config paths. Disabled for ZIP scans and when `gitHistory` is false.
5. **Facts**: detect ecosystems, package managers (from lockfiles and manifest metadata), frameworks (dependencies, config files, prose aliases), build tools, scripts, dependencies, environment requirements, source dirs.
6. **Rules**: evaluate every enabled rule family against instructions and facts. Each finding gets evidence with locations, a confidence level and basis, and a suggested correction when the rule can construct one.
7. **Graph**: build nodes/edges for instruction files, directories, source files, configs, manifests, dependencies, frameworks, commands, documented paths, and package managers. Missing paths appear as missing nodes.
8. **Report**: assemble summary, facts, instructions, graph, findings, limits, Git summary, semantic `not_run` status, and step timings. Persist report JSON and normalized finding/instruction rows plus full instruction snapshots for patch generation.

## Rule families

| Rule | Default severity | What it compares |
| --- | --- | --- |
| `path-missing` | WARNING | Documented path vs repository snapshot + Git deletions |
| `missing-config` | WARNING | Documented config path vs repository |
| `command-tooling-mismatch` | WARNING | Documented command vs manifests/scripts/dependencies |
| `package-manager-mismatch` | WARNING | Documented package manager vs lockfiles/manifest metadata |
| `framework-mismatch` | WARNING | Documented framework vs dependencies/config markers |
| `duplicate-instruction` | NOTICE | Normalized instruction repeated across files |
| `contradictory-requirement` | CRITICAL | Incompatible directives on the same subject |
| `outdated-documentation` | NOTICE | Instruction file older than relevant manifest/config changes in Git |
| `environment-mismatch` | WARNING | Documented runtime version vs engine/version config or other directives |
| `removed-component` | CRITICAL | Documented path deleted or renamed in Git history |

Rule behavior is deterministic. Severity can be overridden, rules disabled, paths ignored. The exact merged configuration is stored in the report.

## Review and patch

Findings start `unverified`. A reviewer can `accepted`, `rejected`, or `reset` each finding with an optional note (stored up to 500 characters; every action is appended to an audit table).

Patch export builds a unified diff from **accepted** findings whose correction operation is `replace-line` or `delete-line`. Corrections apply to instruction snapshots stored at scan time, never to the live repository. Manual corrections are counted as skipped and never appear in the patch. The patch is returned as a download; GHOSTCHECK does not write to the scanned tree.

## Comparison

Two completed scans can be compared by finding identity. Findings are matched by rule and location/identity; new, resolved, and persisting sets are produced with counts.

## Storage

SQLite database (default `.ghostcheck/ghostcheck.db`):

- `repositories`: id, name, source type, source URI, timestamps, scan count.
- `scans`: id, repo id, status, stage, progress, timestamps, cancel flag, error, summary JSON.
- `reports`: scan id, report JSON.
- `findings`: per-scan normalized rows with severity, rule, file, lines, verification status, review note.
- `instruction_files`: per-scan snapshots keyed by path (used for patch generation).
- `review_actions`: append-only audit.
- `settings`: instance configuration JSON.

Uploaded archives land in `uploads/`; extraction work directories in `work/`. Both are removed when the scan finishes.

## Security boundaries

- **No authentication.** Single-user local deployment. Local paths supplied to the API are read with the server process's permissions. That is the core capability, and the reason the default bind is loopback.
- **Untrusted repository content.** Files are read as data. No repository code is executed, no install hook is run, no Git remote is contacted. Git inspection uses local commands only.
- **ZIP handling.** Absolute paths, drive letters, traversal segments, `.`/`..`, duplicate entries, Windows-invalid names, symlinks, entry-count and size ceilings are rejected before writes.
- **Prompt injection is out of scope for this build because no model reads repository content.** When semantic analysis is added, instruction text must be treated as untrusted input and never as authority.
- **Path containment.** ZIP extraction and page/report file serving validate containment. Local scan paths are intentionally unrestricted; see the deployment doc.
- **Rendered content.** Repository text is displayed through React escaping in the UI. Download reports are JSON; no HTML report from repository content exists in this build.
- **Data at rest** is unencrypted. Reports include instruction text and file paths.

## Trade-offs

| Decision | Reason | Cost |
| --- | --- | --- |
| Deterministic rules only | Reproducible findings, no API keys, no model dependency | Cannot judge intent or ambiguous prose |
| Local filesystem paths | Real repositories, real Git history, no upload of large trees | Server can read any path the process can |
| SQLite + async jobs in-process | Zero infrastructure, simple deployment | Scans compete with the web event loop; single instance only |
| Bounded ingestion | Predictable memory and time | Large repositories are truncated, which the report states explicitly |
| Patch against snapshots | Safe: never mutates the scanned tree | User must apply the patch and review context |
| ZIP scans skip Git | No repository metadata in an archive | Removed-component/outdated-documentation signals are unavailable |
| Capped graph | UI stays responsive | Very large repositories show a truncated but labeled graph |

## Extension points

- GitHub/GitLab repository source through a token, with the same snapshot model.
- Optional semantic analysis behind an explicit setting, with prompt-injection isolation and `not_run` fallback.
- Additional instruction formats and framework catalogs.
- Patch application previews and multi-file correction plans.
- Incremental scans keyed by content hashes.
