# GHOSTCHECK CLI Reference

The CLI shares the analyzer with the web app and produces the same `ScanReport`. It is a workspace package, built with `npm run build:packages` and run through npm:

```powershell
npm run cli -- scan <path> [options]
```

Or call the built file directly:

```powershell
node apps/cli/dist/index.js scan <path>
```

| Command | Purpose |
| --- | --- |
| `scan <path>` | Scan a repository directory |
| `compare <base.json> <target.json>` | Compare two saved reports |
| `sarif <report.json>` | Convert a saved report into a SARIF 2.1.0 log |
| `cleanup --db <file> --keep <n>` | Prune older terminal scans per repository from a SQLite database |
| `explain <report.json> <findingId>` | Print full finding detail |
| `config [path]` | Show the resolved configuration |
| `version` | Print tool, schema, and Node versions |

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Scan completed; no `--fail-on` threshold was triggered |
| 1 | Scan or command error (timeout, unreadable report, finding not found) |
| 2 | Findings at or above the `--fail-on` severity exist |
| 64 | Usage error |
| 130 | Interrupted (Ctrl+C); no report is produced |

The default `--fail-on` is `never`, so a completed scan exits 0 regardless of findings unless a threshold is requested.

## `scan`

```
ghostcheck scan <path>
  [--json] [--out <file>] [--db <file>]
  [--config <file>] [--no-repo-config]
  [--fail-on critical|warning|notice|information|never]
  [--max-files N] [--max-duration-ms N] [--no-git]
  [--zip] [--quiet] [--no-progress] [--no-color] [--help]
```

| Flag | Behavior |
| --- | --- |
| `--json` | Print the complete report JSON to stdout; suppresses progress |
| `--out FILE` | Write the report JSON to a file |
| `--db FILE` | Persist the scan in a SQLite database (same schema as the web app) |
| `--config FILE` | Merge a `.ghostcheck.json`-style file over repo config |
| `--no-repo-config` | Ignore `.ghostcheck.json` inside the scanned repository |
| `--fail-on LEVEL` | Exit 2 when any finding is at or above that severity |
| `--max-files N` | Override the file-count ceiling |
| `--max-duration-ms N` | Override the time budget |
| `--no-git` | Disable Git history inspection for this scan |
| `--zip` | Treat the directory as an extracted archive; no Git inspection |
| `--quiet` | Suppress progress and step output |
| `--no-progress` | Suppress only the live progress line |
| `--no-color` | Disable ANSI color |

Examples:

```powershell
# Human-readable scan of the sample fixture
npm run cli -- scan tests/fixtures/sample-repo

# Machine-readable report written and persisted
npm run cli -- scan tests/fixtures/sample-repo --json --out scan.json --db ghostcheck.db

# CI gate: fail on warnings or worse
npm run cli -- scan . --fail-on warning --no-progress

# Uploaded-archive-style scan: no Git history
npm run cli -- scan .\unzipped-repo --zip
```

Human output includes the repository summary, limits and warnings, pipeline step timings, then each finding with rule id, location, confidence, evidence, and the suggested correction. JSON output is the same report the web app downloads.

## `compare`

```
ghostcheck compare <base.json> <target.json> [--json]
```

Compares finding identity sets: new, resolved, and persisting findings, with counts and a one-line summary. Both inputs must be saved `ScanReport` JSON files.

```powershell
npm run cli -- compare before.json after.json --json
```

Always exits 0 when both reports load; errors exit 1.

## `sarif`

```
ghostcheck sarif <report.json> [--out <file>]
```

Converts a saved `ScanReport` JSON file into a SARIF 2.1.0 log for code-scanning dashboards and CI uploaders. Without `--out` the SARIF JSON is printed to stdout; with `--out` it is written to the file and the path is printed. Only rules referenced by findings are declared under `runs[0].tool.driver.rules`. Each result maps severities to SARIF levels (`CRITICAL` -> `error`, `WARNING` -> `warning`, `NOTICE` -> `note`, `INFORMATION` -> `none`), carries the finding ID as `partialFingerprints["ghostcheckFindingId/v1"]`, preserves the instruction snippet and location, and emits a SARIF `fix` for available `replace-line` / `delete-line` corrections. Limit warnings appear as invocation notifications. Manual corrections stay in the result message and properties, without a machine-applied fix.

```powershell
npm run cli -- scan . --json --out scan.json
npm run cli -- sarif scan.json --out ghostcheck.sarif
```

## `cleanup`

```
ghostcheck cleanup --db <file> --keep <n> [--dry-run] [--repo <repoId>] [--json]
```

Applies per-repository retention to a SQLite database created by `scan --db` or the web app. For each repository, the newest `--keep` terminal scans (`completed`, `failed`, `cancelled`) are preserved and older terminal scans are deleted together with their report JSON, instruction snapshots, findings, and review audit rows. Queued and running scans are never counted or removed; cancel them first. `--keep` must be a non-negative integer (`0`–`1000000`). `--repo` limits pruning to one repository id. `--dry-run` reports what would be removed without deleting anything. `--json` prints a machine-readable payload with `keepPerRepo`, `dryRun`, `deletedCount`, `matchedCount`, and the affected scans.

```powershell
npm run cli -- cleanup --db ghostcheck.db --keep 20 --dry-run --json
npm run cli -- cleanup --db ghostcheck.db --keep 20
```

A missing database file exits 1; invalid or missing flags exit 64.

## `explain`

```
ghostcheck explain <report.json> <findingId> [--json]
```

Prints the documented instruction, explanation, evidence list, confidence basis, and suggested correction for one finding.

```powershell
npm run cli -- explain scan.json finding-abc123
```

Unknown finding ids print the known ids and exit 1.

## `config`

```
ghostcheck config [path] [--config <file>] [--json]
```

Resolves the repository root, loads `.ghostcheck.json`, and prints the effective configuration. `--config` overlays another file for inspection.

```powershell
npm run cli -- config . --json
```

Note: the `--json` flag is parsed per command; place it after the command name.

## `version`

```powershell
npm run cli -- version
```

```json
{
  "name": "ghostcheck",
  "version": "0.1.0",
  "schemaVersion": "1.0",
  "node": "v26.15.0"
}
```

## Configuration file

`ghostcheck` reads `.ghostcheck.json` from the detected repository root unless `--no-repo-config` is set.

```json
{
  "disabledRules": ["duplicate-instruction"],
  "severityOverrides": { "outdated-documentation": "WARNING" },
  "ignore": ["vendor/**", "docs/legacy/**"],
  "maxFiles": 8000,
  "maxTotalBytes": 52428800,
  "maxFileBytes": 2097152,
  "maxDurationMs": 60000,
  "gitHistory": true
}
```

Limits are enforced as bounds: `maxFiles` 1–50,000; `maxTotalBytes` 1 KiB–500 MiB; `maxFileBytes` 256 B–10 MiB; `maxDurationMs` 100 ms–10 min. Unknown rule ids and unknown keys are rejected.

## Notes

- The CLI does not upload anything. It reads the target directory and, unless disabled, inspects local Git history.
- Reports contain source line text for findings; treat saved reports as you would the repository itself.
- The CLI has no authentication concerns, but it also has no sandbox: it reads every eligible file in the target directory.
