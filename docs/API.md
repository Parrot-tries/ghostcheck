# GHOSTCHECK API Reference

The web app exposes a JSON HTTP API from the same Next.js server. Default development URL: `http://127.0.0.1:3100`; the production start script uses `http://127.0.0.1:3100` as well. There is no authentication: this API is designed for a local, single-user instance.

All responses are JSON. Errors use a flat shape:

```json
{ "error": "A readable explanation." }
```

Status codes: `200` success, `202` accepted (scan queued), `400` invalid input, `404` unknown resource, `409` invalid state, `413` body too large, `415` wrong content type, `500` internal error.

## `GET /api/health`

```json
{
  "status": "ok",
  "product": "ghostcheck",
  "version": "0.1.0",
  "time": "2026-12-16T10:00:00.000Z",
  "database": { "path": "…/.ghostcheck/ghostcheck.db", "reachable": true },
  "latestScanId": "scan-…"
}
```

The route is dynamic and opens the SQLite store, so a 200 means the data directory is writable.

## Repositories

### `GET /api/repos`

```json
{
  "repos": [
    {
      "id": "repo-…",
      "name": "sample-repo",
      "sourceType": "local",
      "sourceUri": "C:\\work\\sample-repo",
      "createdAt": "2026-12-16T09:59:00.000Z",
      "lastScanAt": "2026-12-16T10:00:00.000Z",
      "scanCount": 1
    }
  ]
}
```

### `POST /api/scans` — start a local scan

```json
{ "path": "C:\\work\\my-repository", "repoId": "repo-optional" }
```

`path` must be an existing directory readable by the server process. Omit `repoId` to create a new repository record; pass an existing local repository id to attach the scan to it.

Response `202`:

```json
{ "scanId": "scan-…", "repoId": "repo-…" }
```

### `POST /api/scans` — upload a ZIP

`multipart/form-data` with one field, `file`, containing a `.zip` archive.

```bash
curl -X POST http://127.0.0.1:3100/api/scans \
  -F "file=@repository.zip"
```

Limits: 100 MiB body, ZIP signature required, entries extracted with path-traversal protection and a total size cap. Archives are treated as extracted snapshots; Git history is not inspected. The archive and extraction directory are deleted when the scan finishes.

Response `202` with `{ "scanId", "repoId" }`.

### `POST /api/repos/{repoId}/scan`

Rescan a repository previously scanned from a local directory. Uploaded-archive repositories cannot be rescanned this way (`400`); upload the archive again.

Response `202` with `{ "scanId", "repoId" }`.

## Scans

### `GET /api/scans`

Query: `repoId` (optional). Returns the most recent 100 scans.

```json
{
  "scans": [
    {
      "id": "scan-…",
      "repoId": "repo-…",
      "repoName": "sample-repo",
      "sourceType": "local",
      "sourceUri": "C:\\work\\sample-repo",
      "status": "completed",
      "progress": 100,
      "stage": "Completed",
      "error": null,
      "createdAt": "2026-12-16T10:00:00.000Z",
      "startedAt": "2026-12-16T10:00:00.100Z",
      "completedAt": "2026-12-16T10:00:01.400Z",
      "cancelRequested": false,
      "summary": {
        "filesScanned": 8,
        "totalBytes": 1657,
        "instructionFiles": 3,
        "instructions": 22,
        "findings": 14,
        "findingsBySeverity": { "CRITICAL": 2, "WARNING": 11, "NOTICE": 1, "INFORMATION": 0 }
      }
    }
  ]
}
```

`status` is `queued`, `running`, `completed`, `failed`, or `cancelled`.

### `GET /api/scans/{scanId}`

```json
{ "scan": { …the scan record above… } }
```

Does not include the full report; fetch that separately.

### `DELETE /api/scans/{scanId}`

Deletes a terminal scan (`completed`, `failed`, or `cancelled`) and all of its normalized rows: report JSON, instruction snapshots, findings, and review audit entries. Returns `{ "deleted": true, "scanId": "scan-…" }`. A queued or running scan returns `409`; an unknown id returns `404`.

```json
{ "deleted": true, "scanId": "scan-…" }
```

### `GET /api/scans/{scanId}/report`

Complete `ScanReport` JSON. `?download=1` adds `Content-Disposition: attachment; filename="ghostcheck-<id>.json"`. `?format=sarif` returns a SARIF 2.1.0 log with `Content-Type: application/sarif+json; charset=utf-8` and, with `?download=1`, filename `ghostcheck-<id>.sarif`. Any other `format` returns `400`.

Report top level:

```json
{
  "schemaVersion": "1.0",
  "scanId": "scan-…",
  "toolVersion": "0.1.0",
  "repoName": "sample-repo",
  "sourceType": "local",
  "generatedAt": "…",
  "durationMs": 912,
  "config": { "disabledRules": [], "severityOverrides": {}, "ignore": [], "maxFiles": 5000, "maxTotalBytes": 26214400, "maxFileBytes": 1048576, "maxDurationMs": 30000, "gitHistory": true },
  "summary": { … },
  "facts": { … },
  "instructionFiles": [ … ],
  "instructions": [ … ],
  "graph": { "nodes": [], "edges": [] },
  "findings": [ … ],
  "limits": { … },
  "git": { … },
  "semantic": { "enabled": false, "status": "not_run", "reason": "No semantic model is configured…" },
  "steps": [ … ]
}
```

Returns `409` while the scan is not completed, `404` if the scan or report is missing.

Finding shape:

```json
{
  "id": "finding-…",
  "ruleId": "package-manager-mismatch",
  "family": "package-manager",
  "title": "Package-manager requirement conflicts with repository evidence",
  "severity": "WARNING",
  "filePath": "AGENTS.md",
  "lineStart": 3,
  "lineEnd": 3,
  "originalText": "Use pnpm to install dependencies and run scripts.",
  "evidence": [
    { "kind": "lockfile", "summary": "package-lock.json is present.", "filePath": "package-lock.json" },
    { "kind": "instruction", "summary": "…", "filePath": "AGENTS.md", "lineStart": 3 }
  ],
  "explanation": "…",
  "confidence": { "level": "high", "basis": "Direct lockfile and instruction evidence." },
  "suggestedCorrection": {
    "available": true,
    "operation": "replace-line",
    "summary": "Replace the package-manager instruction.",
    "replacementText": "Use npm to install dependencies and run scripts.",
    "targetLineStart": 3,
    "targetLineEnd": 3
  },
  "verificationStatus": "unverified"
}
```

Rule ids: `path-missing`, `missing-config`, `command-tooling-mismatch`, `package-manager-mismatch`, `framework-mismatch`, `duplicate-instruction`, `contradictory-requirement`, `outdated-documentation`, `environment-mismatch`, `removed-component`.

### `POST /api/scans/{scanId}/cancel`

Allowed while `queued` or `running`; returns `202` with `{ "cancelRequested": true, "scan": { … } }`. A finished scan returns `409`.

### `GET /api/scans/{scanId}/patch`

Applies accepted findings with an automatic correction to the instruction snapshots and returns a unified diff.

- Default: `text/x-diff`, `Content-Disposition: attachment; filename="ghostcheck-<id>.patch"`.
- `?format=json`: `{ patch, filesChanged, correctionsApplied, skipped }`.
- Response headers: `X-Patch-Files`, `X-Patch-Corrections`, `X-Patch-Skipped`.
- Manual corrections are reported as skipped and never modify files.

### `POST /api/scans/{scanId}/findings/{findingId}/review`

```json
{ "action": "accepted", "note": "Migrated to npm in #142." }
```

`action` is `accepted`, `rejected`, or `reset`. `note` is optional; the route accepts up to 2000 characters and the store keeps at most 500. Only completed scans can be reviewed. Response: `{ "finding": { …updated finding… }, "action": { …stored review action… } }`.

## Retention

### `POST /api/maintenance/prune`

Keeps the newest `keepPerRepo` terminal scans per repository and removes older terminal scans together with their reports, snapshots, findings, and review history. Queued and running scans are never counted or removed.

```json
{ "keepPerRepo": 20, "dryRun": true }
```

`keepPerRepo` is an integer from `0` to `10000`; `dryRun` defaults to `false`. Response:

```json
{
  "keepPerRepo": 20,
  "dryRun": true,
  "deletedCount": 0,
  "matchedCount": 4,
  "scans": [
    {
      "id": "scan-…",
      "repoId": "repo-…",
      "repoName": "sample-repo",
      "status": "completed",
      "sourceType": "local",
      "createdAt": "…",
      "completedAt": "…"
    }
  ]
}
```

When `dryRun` is `true`, `deletedCount` is always `0` and `matchedCount` is the number of scans that would be removed; otherwise `deletedCount` equals `matchedCount`.

## Comparison

### `GET /api/compare?base={scanId}&target={scanId}`

Compares two completed reports by finding identity.

```json
{
  "comparison": {
    "baseScanId": "scan-…",
    "targetScanId": "scan-…",
    "baseCreatedAt": "…",
    "targetCreatedAt": "…",
    "newFindings": [],
    "resolvedFindings": [],
    "persistingFindings": [],
    "counts": { "new": 0, "resolved": 0, "persisting": 14 },
    "summary": "0 new · 0 resolved · 14 persisting"
  }
}
```

Requires two different scan ids with completed reports.

## Configuration

### `GET /api/config`

```json
{
  "config": {
    "disabledRules": [],
    "severityOverrides": {},
    "ignore": [],
    "maxFiles": 5000,
    "maxTotalBytes": 26214400,
    "maxFileBytes": 1048576,
    "maxDurationMs": 30000,
    "gitHistory": true
  },
  "limits": {
    "maxFiles": { "min": 1, "max": 50000 },
    "maxTotalBytes": { "min": 1024, "max": 524288000 },
    "maxFileBytes": { "min": 256, "max": 10485760 },
    "maxDurationMs": { "min": 100, "max": 600000 }
  },
  "rules": [ { "id": "path-missing", "family": "path", "title": "…", "defaultSeverity": "WARNING", "description": "…" } ]
}
```

### `PUT /api/config`

Send a partial or full configuration object. Unknown keys and out-of-range values are rejected with `400`. Disabled rule ids must exist.

### `DELETE /api/config`

Resets the stored configuration to defaults and returns the same envelope as `GET`.

Configuration precedence for a scan:

1. Built-in defaults (`maxFiles` 5000, `maxTotalBytes` 25 MiB, `maxFileBytes` 1 MiB, `maxDurationMs` 30 s, `gitHistory` true).
2. `.ghostcheck.json` at the repository root (unless the caller disables repo config; the web API always honors it).
3. Stored instance configuration from `/api/config`.

The merged configuration is recorded inside the report.
