# GHOSTCHECK

[![CI](https://github.com/Parrot-tries/ghostcheck/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Parrot-tries/ghostcheck/actions/workflows/ci.yml)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933)](https://nodejs.org)
[![Next.js 15](https://img.shields.io/badge/Next.js-15-black)](https://nextjs.org)
[![SQLite](https://img.shields.io/badge/SQLite-local-003b57)](https://sqlite.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**Repository intelligence for AI coding instructions.** GHOSTCHECK compares the instructions in `AGENTS.md`, `CLAUDE.md`, README files, and contributor docs against what actually exists in the repository: files, manifests, lockfiles, package managers, frameworks, scripts, environments, and Git history.

Every finding cites the instruction location, the repository evidence, a confidence basis, and a concrete suggested correction. Nothing is guessed, and nothing is modified without review.

**Product page:** <https://parrot-tries.github.io/ghostcheck/> · **Portfolio case study:** <https://parrot-tries.github.io/#project-ghostcheck> · **Plans and support:** [COMMERCIAL.md](COMMERCIAL.md)

[Quick start](#quick-start) · [CLI](#cli) · [API](#api) · [CI and Action](#ci-and-github-action) · [Deployment](#deployment) · [Verification](#verification) · [Docs](#documentation)

![GHOSTCHECK landing page](docs/screenshots/landing.png)

## Contents

- [Why](#why) · [What it does](#what-it-does) · [How a scan runs](#how-a-scan-runs) · [Example finding](#example-finding) · [Screenshots](#screenshots) · [Quick start](#quick-start) · [CLI](#cli) · [API](#api) · [CI and GitHub Action](#ci-and-github-action) · [Deployment](#deployment)
- [Architecture summary](#architecture-summary) · [Verification](#verification) · [Scope](#scope) · [Limits](#limits) · [Plans and support](#plans-and-support) · [Documentation](#documentation) · [License](#license)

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

## How a scan runs

1. **Ingest** the repository from a local path or a ZIP archive. Limits and every applied bound are written into the report.
2. **Discover** instruction files: `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, Cursor, Windsurf and Cline rules, Copilot instructions, `CONTRIBUTING`, README files and `docs/`.
3. **Extract** commands, paths, package managers, frameworks, environments and conventions with their file and line range.
4. **Collect repository facts** from manifests, lockfiles, dependencies, scripts, source directories and bounded local Git history.
5. **Apply the 10 deterministic rules** and attach evidence, a confidence basis and a suggested correction to every finding.
6. **Report** schema-versioned JSON, SARIF 2.1.0, a finding comparison between scans and a unified patch export for accepted automatic corrections.

## Example finding

A scan of a repository whose `AGENTS.md` says `pnpm` while `package-lock.json` is checked in produces a finding like this (abridged from [docs/API.md](docs/API.md)):

```json
{
  "ruleId": "package-manager-mismatch",
  "family": "package-manager",
  "title": "Package-manager requirement conflicts with repository evidence",
  "severity": "WARNING",
  "filePath": "AGENTS.md",
  "lineStart": 3,
  "lineEnd": 3,
  "originalText": "Use pnpm to install dependencies and run scripts.",
  "evidence": [
    { "kind": "lockfile", "summary": "package-lock.json is present.", "filePath": "package-lock.json" }
  ],
  "confidence": { "level": "high", "basis": "Direct lockfile and instruction evidence." },
  "suggestedCorrection": {
    "available": true,
    "operation": "replace-line",
    "replacementText": "Use npm to install dependencies and run scripts."
  },
  "verificationStatus": "unverified"
}
```

A review accepts, rejects or resets each finding with an optional note; accepted automatic corrections are exported as a diff and never written to the scanned tree.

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

### CI and GitHub Action

`action.yml` is a composite GitHub Action that builds GHOSTCHECK, scans the caller's checked-out repository, writes a JSON report, optionally converts it to SARIF 2.1.0, and exits with the CLI code:

```yaml
jobs:
  instructions:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: Parrot-tries/ghostcheck@main
        with:
          path: .
          fail-on: warning
          out: ghostcheck-report.json
          sarif: ghostcheck.sarif
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: ghostcheck-report
          path: |
            ghostcheck-report.json
            ghostcheck.sarif
```

The CI workflow (`.github/workflows/ci.yml`) builds the workspace, runs the Vitest suites, exercises `scripts/action-run.sh` against both fixtures, and runs Playwright. Inputs, outputs and the direct CLI alternative: [docs/CI.md](docs/CI.md).

### Deployment

The default path is a local Node.js 24+ process on `127.0.0.1:3100` with SQLite under `GHOSTCHECK_DATA_DIR`. A `Dockerfile` and `docker-compose.yml` are included; Compose publishes `127.0.0.1:3100` only. Docker was unavailable in the authoring workspace, so the container build has not been run locally and is labelled unverified in the verification table. Setup, data layout, backup and the authenticating reverse-proxy profile: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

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
action.yml      composite GitHub Action wrapper
scripts/        action-run.sh, capture_screenshots.mjs, make-bin.mjs
site/           static product page published to GitHub Pages
docs/           API.md, CLI.md, CI.md, DEPLOYMENT.md, screenshots/
Dockerfile      single-container build and run (not built in the authoring workspace)
docker-compose.yml  loopback-only Compose profile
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

Verified on 2026-12-24 (Windows 11, Node 26.15.0):

- `npm run build` — **success** (packages, CLI, and all web routes).
- `npm test` — **52 tests passed** across 8 files (~43 s).
- `npm run test:e2e` — **8 Playwright tests** covering landing/health/security headers, local scan validation and completion, review + patch export, instruction explorer, graph, rescan/compare, configuration persistence/reset, ZIP scan with zero findings, and unknown-scan 404s (verified through GitHub Actions, [run 51625668436](https://github.com/Parrot-tries/ghostcheck/actions/runs/51625668436)).
- GitHub Actions `ci.yml` — build, 52 unit tests, `scripts/action-run.sh` fixture checks, and Playwright browser suite ([run 51625668436](https://github.com/Parrot-tries/ghostcheck/actions/runs/51625668436)).
- GitHub Pages `pages.yml` — deploys `site/` to <https://parrot-tries.github.io/ghostcheck/> ([run 51625668460](https://github.com/Parrot-tries/ghostcheck/actions/runs/51625668460)).
- Docker image build and Compose run — **not verified locally**; Docker was unavailable in the authoring workspace and the files are packaged unbuilt there.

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

## Plans and support

GHOSTCHECK is MIT-licensed. The source stays MIT under every plan, with no license gates, seat checks or telemetry.

| Plan | Price | Scope |
| --- | --- | --- |
| Community | $0 | Full source, local dashboard, API, CLI, action wrapper, rules, reports and docs |
| Commercial setup | $490 one-time | Private build and deployment, CI wiring in one repository, two repositories scanned with a walkthrough, handover notes, 30 days of email support |
| Maintainer support | $99/month | Priority email replies, dependency and runtime upgrade reviews, up to two report triages and one configuration review per month |

Plans are invoiced by email; this repository and the static page do not process card payments. GHOSTCHECK is a local-first tool, not a hosted multi-tenant service. Scope, exclusions and verification caveats: [COMMERCIAL.md](COMMERCIAL.md).

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) — components, pipeline, rules, storage, security boundaries, trade-offs
- [docs/API.md](docs/API.md) — endpoints, payloads, status codes
- [docs/CLI.md](docs/CLI.md) — commands, flags, exit codes, configuration file
- [docs/CI.md](docs/CI.md) — GitHub Action wrapper, inputs, outputs, SARIF upload and direct CLI usage
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — install, run, data layout, Docker, reverse proxy, operations
- [COMMERCIAL.md](COMMERCIAL.md) — paid setup and support plans, scope, exclusions, how to start
- [ROADMAP.md](ROADMAP.md) — completed work, next milestones, release criteria
- [PRIOR_ART.md](PRIOR_ART.md) — overlapping standards, tools, and honest differentiation
- [SECURITY.md](SECURITY.md) — security model, controls, known limitations
- [CONTRIBUTING.md](CONTRIBUTING.md) — setup, tests, conventions, PR process
- [CHANGELOG.md](CHANGELOG.md) — release history
- [Product page](https://parrot-tries.github.io/ghostcheck/) — screenshots, plans, verification status

## License

MIT. See [LICENSE](LICENSE).
