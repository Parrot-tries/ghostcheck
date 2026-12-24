# Changelog

All notable changes to GHOSTCHECK are recorded here. The format follows Keep a Changelog; versions use semantic versioning.

## [Unreleased]

### Added

- SARIF 2.1.0 export: `toSarif(report)` in `@ghostcheck/analyzer`, `ghostcheck sarif <report.json> [--out <file>]`, `GET /api/scans/{id}/report?format=sarif`, and a Download SARIF action on completed scans.
- SARIF results map severity to level, preserve location/snippet/fingerprint, declare only referenced rules, emit fixes for automatic corrections, and surface limit warnings as invocation notifications.
- Retention and cleanup: `GhostcheckStore.deleteScan()` and `pruneScans()`, `DELETE /api/scans/{scanId}`, `POST /api/maintenance/prune`, `ghostcheck cleanup --db <file> --keep <n> [--dry-run] [--repo <repoId>] [--json]`, and a Retention and cleanup panel on `/history`. Pruning keeps the newest terminal scans per repository and removes older terminal scans with their reports, snapshots, findings, and review audit rows; queued/running scans are never removed.
- Composite GitHub Action `action.yml` with inputs `path`, `fail-on`, `out`, `sarif`, `config`, `db`, `no-git`, `max-files`, `max-duration-ms`, `extra-args`; outputs `report`, `sarif`, `exit-code`; entrypoint `scripts/action-run.sh`.
- CI workflow smoke checks for the action wrapper against `tests/fixtures/sample-repo` (exit 2, report + SARIF written) and `tests/fixtures/clean-repo` (exit 0).
- Static product page in `site/` (hero, rules, screenshots, quick start, plans, verification, limits, docs) and `.github/workflows/pages.yml` deploying it to GitHub Pages.
- `Dockerfile`, `.dockerignore` and `docker-compose.yml` publishing `127.0.0.1:3100:3100` with a persistent `/data` volume. Not built or run in the authoring workspace because Docker was unavailable; treated as unverified until validated on a Docker host.
- `docs/CI.md` covering the action, inputs/outputs, SARIF upload and direct CLI alternative.
- `COMMERCIAL.md` covering Community ($0), Commercial setup ($490 one-time) and Maintainer support ($99/month), scope, exclusions and verification status. Invoiced by email; source stays MIT.
- README test count updated to 52 tests across 8 files; 8 Playwright tests remain in one spec.

## [0.1.0] - 2026-12-16

### Added

- Local repository scans with root detection and in-place reads.
- ZIP archive uploads with traversal-safe extraction, entry/size ceilings, and cleanup.
- Instruction discovery for AGENTS.md, CLAUDE.md, GEMINI.md, .cursorrules, .windsurfrules, .clinerules, Copilot instructions, Cursor rules, contributing files, root READMEs, and docs.
- Structured instruction extraction with line ranges and category classification.
- Repository facts: ecosystems, manifests, lockfiles, dependencies, scripts, package managers, frameworks, build tools, source dirs, environment requirements.
- Ten deterministic rules: path-missing, missing-config, command-tooling-mismatch, package-manager-mismatch, framework-mismatch, duplicate-instruction, contradictory-requirement, outdated-documentation, environment-mismatch, removed-component.
- Evidence, confidence basis, and suggested corrections on findings.
- Bounded Git history inspection for deletions, renames, and stale documentation.
- Repository graph with bounded nodes and edges.
- Finding review with accept/reject/reset and an append-only audit.
- Unified patch export from accepted automatic corrections.
- Scan comparison by finding identity.
- Schema-versioned JSON reports shared by web and CLI.
- SQLite persistence with migrations and interrupted-scan recovery.
- Next.js interface: landing, onboarding, repositories, history, findings, instruction explorer, graph explorer, configuration, docs, 404/error states.
- CLI: scan, compare, explain, config, version with documented exit codes.
- 45 Vitest tests and 8 Playwright browser tests.
- Documentation set: README, architecture, roadmap, prior art, security, contributing, API, CLI, deployment.

### Known limitations

- No authentication; single-user local deployment only.
- No GitHub API integration in this release.
- Semantic/LLM analysis is `not_run`.
- Instruction extraction is heuristic and English-centric.
- Ingestion and graph ceilings truncate very large repositories; the report states it.
- ZIP scans have no Git history.
- Patch export is a diff, applied manually.

[Unreleased]: https://github.com/Parrot-tries/ghostcheck/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Parrot-tries/ghostcheck/releases/tag/v0.1.0
