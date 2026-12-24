# GHOSTCHECK in CI and the GitHub Action wrapper

GHOSTCHECK ships a composite GitHub Action at the repository root (`action.yml`) plus a CLI with stable exit codes. Both use the same deterministic analyzer and produce the same JSON `ScanReport`.

## GitHub Action

The action builds GHOSTCHECK from the action repository, runs a read-only scan against the caller's checked-out workspace, writes a JSON report, optionally converts it to SARIF 2.1.0, and exits with the CLI code.

```yaml
name: Instruction drift

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  ghostcheck:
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
          if-no-files-found: ignore
```

Pin the action to a full commit SHA instead of `@main` when you need reproducible CI. The action uses the CLI code at the ref you select; it is not read from a published npm package.

### Requirements and behavior

- The action sets up Node.js 24 and runs `npm ci` plus `npm run build` inside the action checkout on each job. The caller repository needs no Ghostcheck installation.
- Linux and macOS GitHub-hosted runners are supported. GitHub-hosted Windows runners include Git Bash, but the public workflow only exercises Linux.
- `npm ci` and `npm run build` need network access to the npm registry unless your runner provides a registry mirror.
- The scan is read-only and never runs repository scripts. It reads files under `path` plus bounded local Git history unless `no-git` is true.
- If the scan reports findings at or above `fail-on`, the action step fails with exit code `2` after writing the report and SARIF files. Use `actions/upload-artifact` with `if: always()` to keep them for failed runs.
- `out` defaults to `$RUNNER_TEMP/ghostcheck-report.json`. Relative `out`, `sarif`, `config` and `db` paths resolve from the working directory, which is the caller workspace.

### Inputs

| Input | Default | Description |
| --- | --- | --- |
| `path` | `.` | Repository directory to scan, relative to the caller workspace or absolute on the runner. |
| `fail-on` | `warning` | Fail with exit 2 when a finding is at or above `critical`, `warning`, `notice` or `information`. Use `never` to always exit 0 when the scan completes. |
| `out` | `$RUNNER_TEMP/ghostcheck-report.json` | Path for the JSON report. Parent directories are created. |
| `sarif` | empty | Optional path for a SARIF 2.1.0 export generated from the JSON report. Parent directories are created. |
| `config` | empty | Optional JSON config file merged over repository config. |
| `db` | empty | Optional SQLite database path to persist the scan. Not uploaded by the action. |
| `no-git` | `false` | Set to `true` to skip local Git history inspection. |
| `max-files` | empty | Optional file-count ceiling (1-50000). |
| `max-duration-ms` | empty | Optional scan time budget in milliseconds (100-600000). |
| `extra-args` | empty | Additional whitespace-separated scan flags appended to the command. |

### Outputs

| Output | Description |
| --- | --- |
| `report` | Path to the written JSON report. |
| `sarif` | Path to the written SARIF log when `sarif` was set. |
| `exit-code` | CLI exit code for the scan step: `0` clean, `1` error, `2` findings at or above `fail-on`, `64` usage. |

## Optional SARIF upload

If the repository uses GitHub code scanning, upload the generated SARIF log after the scan. Give the job the required permission:

```yaml
permissions:
  contents: read
  security-events: write

jobs:
  ghostcheck:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: Parrot-tries/ghostcheck@main
        with:
          fail-on: warning
          out: ghostcheck-report.json
          sarif: ghostcheck.sarif
      - uses: github/codeql-action/upload-sarif@v3
        if: always() && hashFiles('ghostcheck.sarif') != ''
        with:
          sarif_file: ghostcheck.sarif
```

SARIF results map severities to levels (`CRITICAL` to `error`, `WARNING` to `warning`, `NOTICE` to `note`, `INFORMATION` to `none`), carry stable finding fingerprints and include fixes for automatic corrections.

## Direct CLI alternative

If you prefer not to use the action wrapper, run the CLI from a job step:

```yaml
jobs:
  ghostcheck:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          path: target
      - uses: actions/setup-node@v5
        with:
          node-version: "24"
      - uses: actions/checkout@v5
        with:
          repository: Parrot-tries/ghostcheck
          path: .ghostcheck-tool
      - name: Build GHOSTCHECK
        working-directory: .ghostcheck-tool
        run: |
          npm ci --no-audit --no-fund
          npm run build
      - name: Scan repository
        run: |
          node .ghostcheck-tool/apps/cli/dist/index.js scan target \
            --fail-on warning \
            --out ghostcheck-report.json \
            --no-color --no-progress
```

The CLI reads `.ghostcheck.json` from the scanned repository unless `--no-repo-config` is passed. See [CLI.md](CLI.md) for command details and exit codes.

## Verifying the wrapper locally

The CI workflow runs `scripts/action-run.sh` against the checked-in sample fixture, so the shell wrapper is exercised without GitHub. To reproduce the check on a machine with Bash:

```bash
GHOSTCHECK_INPUT_PATH=tests/fixtures/sample-repo \
GHOSTCHECK_INPUT_FAIL_ON=warning \
GHOSTCHECK_INPUT_OUT=/tmp/ghostcheck-report.json \
GHOSTCHECK_INPUT_SARIF=/tmp/ghostcheck.sarif \
bash scripts/action-run.sh
```

The sample fixture intentionally contains findings, so exit code `2` is expected and both files are written. Use `GHOSTCHECK_INPUT_FAIL_ON=never` to expect exit code `0`.
