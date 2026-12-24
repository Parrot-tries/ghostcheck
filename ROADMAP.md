# GHOSTCHECK Roadmap

## Completed (0.1.0)

- Local directory scans with repository-root detection.
- ZIP archive upload with traversal-safe extraction and cleanup.
- Instruction discovery across AGENTS.md, CLAUDE.md, GEMINI.md, .cursorrules, .windsurfrules, .clinerules, Copilot instructions, Cursor rules, contributing files, root READMEs, and docs.
- Instruction extraction with line ranges and category classification.
- Repository fact analysis: ecosystems, manifests, lockfiles, dependencies, scripts, package managers, frameworks, build tools, source dirs, environment requirements.
- Ten deterministic consistency rules with evidence, confidence, and suggested corrections.
- Bounded local Git history inspection for deletions, renames, and stale documentation signals.
- Repository graph with instruction, file, config, manifest, dependency, framework, command, and package-manager nodes.
- Finding review workflow with accept/reject/reset and an append-only audit.
- Unified patch export from accepted automatic corrections (never writes to the scanned tree).
- Scan comparison by finding identity.
- JSON reports, downloadable, schema-versioned.
- Web UI: landing, onboarding, repositories, scan history, findings list and detail, instruction explorer, graph explorer, configuration, docs, 404/error states.
- CLI: scan, compare, explain, config, version, with stable exit codes and CI gating.
- SQLite persistence with migrations and interrupted-scan recovery.
- 52 unit/integration tests across 8 files and a Playwright suite covering the primary flows.

## Current development (0.1.x)

- SARIF 2.1.0 export through the analyzer, CLI, HTTP API and web UI.
- Report retention and cleanup: per-repository pruning via store, CLI, API, and the `/history` UI, plus single-scan deletion for terminal scans.
- Composite GitHub Action (`action.yml`) and `scripts/action-run.sh` wrapper with JSON report, optional SARIF output, stable exit codes and CI fixture checks.
- CI workflow extended with action wrapper smoke checks; static product page (`site/`) with a GitHub Pages workflow.
- `Dockerfile`, `.dockerignore` and loopback-only `docker-compose.yml` (packaged; unverified locally because Docker is unavailable in the authoring workspace).
- Commercial documentation (`COMMERCIAL.md`) for optional setup and maintainer support plans; source remains MIT.
- 52 unit/integration tests across 8 files.

## Planned

### Near term

- GitHub repository source (public and token-authenticated private) using the same snapshot model, with an explicit read-only scope.
- `.ghostcheck.json` schema documentation and example repository.
- More rule fixtures: monorepos, Python-only projects, Go/Rust projects, Docker-first repositories.
- Structured repair plans beyond single-line replacements.

### Medium term

- Optional semantic analysis: a provider interface, explicit opt-in, prompt-injection isolation, and a hard `not_run` fallback. No model output may become a finding without deterministic evidence.
- Incremental rescans keyed by content hashes.
- Authenticated deployment profile with a documented reverse-proxy setup.
- Graph filtering and path-based focus.

### Longer term

- Pull-request annotations for instruction drift.
- Multi-repository organization views without tenant isolation claims.
- Localization of the interface.

## Known limitations

- The product has no authentication and is single-user by design.
- Local scans read paths with server-process permissions; it is not a sandbox.
- Instruction extraction is heuristic and English-centric; ambiguous prose can be missed or over-read.
- Rules can produce false positives and false negatives; every finding carries evidence and a confidence basis, not a guarantee.
- Semantic/LLM analysis is deliberately `not_run` in 0.1.0.
- Git history is bounded to the latest 200 commits and local repositories.
- ZIP scans have no Git history, so history-dependent rules cannot fire.
- Ingestion ceilings (5,000 files / 25 MiB / 30 s by default) truncate large repositories; the report states this.
- Graph output is capped at 450 nodes and 900 edges.
- Patch export is a diff against scan-time snapshots; it is not applied automatically.
- No hosted demo, no fabricated repository data.
- Docker and Compose files are packaged but unverified locally; validate on a Docker host before using in production.
- The GitHub Action rebuilds from source per job and does not yet have a published npm package or prebuilt binary.

## Release criteria for 0.2.0

- GitHub source is read-only, token-scoped, and documented.
- Any semantic feature is opt-in, isolated, and cannot silently replace deterministic evidence.
- All existing tests pass; new source/rules fixtures are added.
- Documentation states exactly what the new source and analysis do and do not prove.
