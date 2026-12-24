# GHOSTCHECK

[![CI](https://github.com/Parrot-tries/ghostcheck/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Parrot-tries/ghostcheck/actions/workflows/ci.yml)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933)](https://nodejs.org)
[![Next.js 15](https://img.shields.io/badge/Next.js-15-black)](https://nextjs.org)
[![SQLite](https://img.shields.io/badge/SQLite-local-003b57)](https://sqlite.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**Repository intelligence for AI coding instructions.** GHOSTCHECK compares the instructions in `AGENTS.md`, `CLAUDE.md`, README files, and contributor docs against what actually exists in the repository: files, manifests, lockfiles, package managers, frameworks, scripts, environments, and Git history.

Every finding cites the instruction location, the repository evidence, a confidence basis, and a concrete suggested correction. Nothing is guessed, and nothing is modified without review.

**Portfolio case study:** <https://parrot-tries.github.io/#project-ghostcheck>

[Quick start](#quick-start) · [CLI](#cli) · [API](#api) · [Architecture](#architecture-summary) · [Verification](#verification) · [Docs](#documentation)

![GHOSTCHECK landing page](docs/screenshots/landing.png)

## Contents

- [Why](#why) · [What it does](#what-it-does) · [Screenshots](#screenshots) · [Quick start](#quick-start) · [CLI](#cli) · [API](#api)
- [Architecture summary](#architecture-summary) · [Verification](#verification) · [Scope](#scope) · [Limits](#limits) · [Documentation](#documentation) · [License](#license)

## Why

AI coding agents now follow repository instructions for builds, tests, paths, package managers, and conventions. When those instructions drift, the agent confidently does the wrong thing:

- The docs say `pnpm`, the lockfile says `npm`.
- A documented script path was deleted three releases ago.
- Two instruction files disagree about indentation or test commands.
- The README requires Node 20 while `engines` requires Node 24.
- A framework is documented but absent from dependencies.

GHOSTCHECK makes that drift visible, with evidence, before an agent burns a session on it.

## What it does

| Capability | Detail |
| --- | --- |
| Repository sources | Local directories, or a ZIP archive upload |
| Instruction discovery | AGENTS.md, CLAUDE.md, GEMINI.md, `.cursorrules`, `.windsurfrules`, `.clinerules`, Copilot instructions, Cursor rules, CONTRIBUTING, root README, `docs/` |
| Extraction | Commands, builds, tests, paths, frameworks, package managers, dependencies, architecture, environment, conventions — with line ranges |
| Repository facts | Ecosystems, manifests, lockfiles, dependencies, scripts, package managers, frameworks, build tools, source dirs, environment requirements |
| Consistency rules | 10 deterministic rules across paths, configs, commands, package managers, frameworks, duplicates, contradictions, documentation staleness, environments, removed components |
| Review | Accept, reject, or reset each finding with a note and an audit trail |
| Corrections | Unified patch export from accepted automatic corrections; never writes to the scanned tree |
| History | Bounded local Git inspection for deleted/renamed components and stale docs |
| Reports | Schema-versioned JSON and SARIF 2.1.0, downloadable from the UI, CLI or API (the SARIF log carries rule metadata, automatic-correction fixes and stable finding fingerprints) |
| Comparison | Finding sets between two scans: new, resolved, persisting |

## Screenshots

| Scan report | Findings dashboard | Finding detail |
| --- | --- | --- |
| ![Scan report](docs/screenshots/scan-report.png) | ![Findings dashboard](docs/screenshots/findings.png) | ![Finding detail](docs/screenshots/finding-detail.png) |

## Quick start

Requirements: **Node.js 24+** (verified on Node 26.15.0) and npm 11+.

Run from the repository root:

```powershell
npm ci
npm run build
npm run start:web
```

Open <http://127.0.0.1:3100>.

Scan a repository from the UI (`New scan` → local path or ZIP), or use the CLI:

```powershell
npm run cli -- scan C:\work\my-repository --fail-on warning
```

The first run creates `.ghostcheck/ghostcheck.db` (or `GHOSTCHECK_DATA_DIR`).

### CLI

```powershell
npm run cli -- scan <path> [--json] [--out report.json] [--db ghostcheck.db]
npm run cli -- scan <path> --fail-on warning        # CI gate, exit 2 on findings
npm run cli -- compare before.json after.json --json
npm run cli -- sarif report.json --out report.sarif
npm run cli -- cleanup --db ghostcheck.db --keep 20 --dry-run
npm run cli -- explain report.json <findingId>
npm run cli -- config . --json
npm run cli -- version
```

Exit codes: `0` success, `1` error, `2` findings at/above `--fail-on`, `64` usage, `130` interrupted. Full reference: [docs/CLI.md](docs/CLI.md).

### API

The web app exposes a JSON API on the same port: health, repositories, scans (local and ZIP), scan report download, finding review, patch export, comparison, and configuration. See [docs/API.md](docs/API.md).

Highlights:

```text
GET  /api/health
POST /api/scans                    { "path": "C:\\work\\repo" }  or multipart ZIP
GET  /api/scans/{id}               DELETE /api/scans/{id}
GET  /api/scans/{id}/report?download=1
POST /api/maintenance/prune        { "keepPerRepo": 20, "dryRun": true }
GET  /api/scans/{id}/report?format=sarif&download=1
GET  /api/scans/{id}/patch
POST /api/scans/{id}/findings/{findingId}/review
GET  /api/compare?base=…&target=…
GET  /api/config    PUT /api/config    DELETE /api/config
```

## Architecture summary

```
Next.js web + API routes (3100)
        │ in-process
@ghostcheck/analyzer
  ingestion → instruction extraction → Git history → repository facts
  → deterministic rules → repository graph → report
        │
@ghostcheck/core  — SQLite store, file walking, ignore rules, Git, ZIP, patches
@ghostcheck/shared — types, rule catalog, zod schemas
@ghostcheck/cli   — same analyzer, no HTTP
```

Scans run asynchronously inside the Node process; progress is persisted in SQLite and polled by the UI. Reports, findings, instruction snapshots, and review actions are stored together. Full detail: [ARCHITECTURE.md](ARCHITECTURE.md).

### Repository layout

```text
apps/
  web/          Next.js 15 dashboard and API routes (port 3100)
  cli/          @ghostcheck/cli command tree
packages/
  analyzer/     ingestion, instruction extraction, Git history, rules, repository graph
  core/         SQLite store, file walking, ignore rules, Git, ZIP, patches
  shared/       types, rule catalog, zod schemas
tests/
  unit/         Vitest suites
  e2e/          Playwright suites
  fixtures/     sample-repo and clean-repo
scripts/        capture_screenshots.mjs, make-bin.mjs
docs/           API.md, CLI.md, DEPLOYMENT.md, screenshots/
```

## Verification

Run from the repository root:

```powershell
npm ci
npm run build
npm test
npm run typecheck
npx playwright install chromium
npm run test:e2e
```

Verified on 2026-12-16 (Windows 11, Node 26.15.0):

- `npm run build` — **success** (packages, CLI, and all web routes).
- `npm test` — **45 tests passed** across 7 files (~11.3 s).
- `npm run test:e2e` — **8 Playwright tests passed** (~18.8 s), covering landing/health/security headers, local scan validation and completion, review + patch export, instruction explorer, graph, rescan/compare, configuration persistence/reset, ZIP scan with zero findings, and unknown-scan 404s.

There are no benchmark claims and no synthetic repository data. `tests/fixtures/sample-repo` is a small checked-in repository designed to trigger the rules; `clean-repo` is designed to produce zero findings.

## Scope

What GHOSTCHECK deliberately does not do in this build:

- **No semantic/LLM analysis in this build.** `report.semantic` is always `{ "enabled": false, "status": "not_run", "reason": … }`.
- **No GitHub API integration yet.** Repository sources are local paths and ZIP archives.
- **No automatic file modification.** Patch export is a diff against scan-time snapshots.
- **No authentication.** Single-user local deployment; there is no fake login.
- **No invented repository data or demo scans.** The UI shows empty states until you scan something.

## Limits

- Ingestion defaults: 5,000 files, 25 MiB total, 1 MiB per file, 30 s — all adjustable and recorded in the report.
- Git history is bounded to the latest 200 commits and local repositories only.
- ZIP scans have no Git history; history-dependent rules cannot fire.
- Graph output is capped at 450 nodes / 900 edges.
- Instruction extraction is heuristic and English-centric; uncertain prose can be missed or over-read.
- The product is a single-user local service without tenant isolation. Do not expose it publicly without an authenticated proxy.
- Reports contain repository text and paths; protect the data directory.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — components, pipeline, rules, storage, security boundaries, trade-offs
- [docs/API.md](docs/API.md) — endpoints, payloads, status codes
- [docs/CLI.md](docs/CLI.md) — commands, flags, exit codes, configuration file
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — install, run, data layout, reverse proxy, operations
- [ROADMAP.md](ROADMAP.md) — completed work, next milestones, release criteria
- [PRIOR_ART.md](PRIOR_ART.md) — overlapping standards, tools, and honest differentiation
- [SECURITY.md](SECURITY.md) — security model, controls, known limitations
- [CONTRIBUTING.md](CONTRIBUTING.md) — setup, tests, conventions, PR process
- [CHANGELOG.md](CHANGELOG.md) — release history

## License

MIT. See [LICENSE](LICENSE).
