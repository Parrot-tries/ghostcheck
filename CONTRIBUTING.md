# Contributing to GHOSTCHECK

## Requirements

- Node.js 24+ (verified on Node 26.15.0)
- npm 11+
- Git, for history-related tests and local scans

## Setup

```powershell
cd projects/ghostcheck
npm ci
npm run build
```

Run the web app in development:

```powershell
npm run dev:web
```

Open <http://127.0.0.1:3100>.

## Commands

```powershell
npm run build          # packages, CLI, and web production build
npm run typecheck      # package build + web typecheck
npm test               # package build + Vitest unit/integration tests
npm run test:e2e       # Playwright browser suite (port 3123)
npm run cli -- --help  # CLI through the workspace
```

The Playwright config creates a fresh SQLite data directory per run. `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` can point at an existing Chromium build when browser downloads are unavailable.

## Repository layout

```
packages/shared     types, rule catalog, zod schemas
packages/core       SQLite store, ingestion, ignore, Git, ZIP, patch
packages/analyzer   extraction, facts, rules, graph, pipeline
apps/web            Next.js UI and API route handlers
apps/cli            command-line surface
tests/unit          Vitest tests
tests/e2e           Playwright tests
tests/fixtures      sample-repo (findings) and clean-repo (zero findings)
```

## Coding conventions

- Strict TypeScript; `noUncheckedIndexedAccess` is on.
- ESM with NodeNext resolution.
- Types live in `packages/shared` when they cross package boundaries.
- Deterministic logic in the analyzer; no model calls and no network calls in rule evaluation.
- Bound every collection, loop over repository content, and stored payload.
- Prepared SQL statements; never concatenate user input into SQL.
- File paths normalized to POSIX form inside reports (`toPosix`).
- Errors become bounded messages; never persist raw stack traces into scan records.
- UI: server components by default, client components only for interactivity. All repository text rendered through React escaping.
- No fake data, placeholder verdicts, or optimistic summaries.

## Tests

- Every rule change needs a fixture demonstrating the trigger and a non-trigger case.
- Every bug fix needs a regression test that fails before the fix.
- Store changes need tests for migrations, transactions, review updates, and recovery.
- CLI changes need exit-code assertions.
- UI changes on primary flows need Playwright coverage.
- Run `npm run build`, `npm test`, and `npm run test:e2e` before opening a pull request. Do not delete or skip failing tests to get green.

Fixtures are checked-in repositories. If you change them, update expected counts and assertions deliberately and explain the change.

## Pull requests

1. Branch from `main`.
2. Keep the change focused; avoid unrelated refactors.
3. Update documentation when behavior, limits, or interfaces change.
4. Add a `CHANGELOG.md` entry under `Unreleased` for user-visible changes.
5. Confirm no secrets, data directories, build output, or `node_modules` are staged.
6. State the exact commands and results you ran.

Review looks for: honest evidence, bounded resource use, path and ZIP containment, prepared SQL, type/model agreement, and deterministic rule behavior.

## Issues

Include the exact command, platform, Node version, a minimal repository or ZIP, and observed output. Do not attach confidential repositories. Security issues follow `SECURITY.md`.
