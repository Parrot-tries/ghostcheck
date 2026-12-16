# GHOSTCHECK deployment notes

GHOSTCHECK runs as one Next.js server process backed by SQLite and a local data directory. There is no database server, no queue service, and no external API. This is a local-first, single-user product; the build has no authentication and no tenant isolation.

## Requirements

- Node.js 24+ (developed and verified on Node 26.15.0)
- npm 11+
- A writable data directory (default `./.ghostcheck`)
- Optional: `git` on the target machine when scanning repositories that have Git history

`node:sqlite` is used directly. Node versions before the unflagged SQLite module will fail at import time, which is why the supported floor is Node 24.

## Install and build

```powershell
cd projects/ghostcheck
npm ci
npm run build
```

`npm ci` installs the workspace packages, the web app, and Playwright. The build compiles `shared`, `core`, `analyzer`, the CLI, then the Next.js app.

## Run

```powershell
$env:GHOSTCHECK_DATA_DIR = "C:\ghostcheck-data"
npm run start:web
```

Open <http://127.0.0.1:3100>. Health check: `Invoke-RestMethod http://127.0.0.1:3100/api/health`.

Ports:

- `3100` — production `next start` and `next dev`
- `3123` — Playwright's isolated production server

The server writes `.ghostcheck/` relative to its working directory unless `GHOSTCHECK_DATA_DIR` is set. Set it explicitly for anything other than a throwaway local run.

## Data layout

```
<GHOSTCHECK_DATA_DIR>/
  ghostcheck.db          # SQLite: repos, scans, reports, findings, reviews, settings
  uploads/               # ZIP archives, removed after the scan
  work/                  # ZIP extraction directories, removed after the scan
```

Repository directories are not copied. A local scan reads the path in place; the store keeps the path in the repository record and a snapshot of instruction files for patch generation.

Back up by stopping the server and copying the data directory. Deleting `ghostcheck.db` resets the instance; uploaded archives are not retained.

## Environment reference

| Variable | Default | Purpose |
| --- | --- | --- |
| `GHOSTCHECK_DATA_DIR` | `./.ghostcheck` | Database, uploads, work directories |
| `GHOSTCHECK_DB_PATH` | `<data>/ghostcheck.db` | Explicit database path |

No other environment variables are read by the application. Scan limits are controlled through `/config` or `.ghostcheck.json`.

## Upload limits

- HTTP ZIP body: 100 MiB (`105 MiB` content-length guard).
- ZIP entries: 5,000 maximum.
- Uncompressed total: 250 MiB.
- Single entry: 100 MiB.
- Absolute paths, traversal segments, duplicate names, and Windows-invalid names abort the whole extraction before bytes are written.

Scan limits (defaults, adjustable):

| Limit | Default | Allowed |
| --- | --- | --- |
| Files scanned | 5,000 | 1–50,000 |
| Total bytes read | 25 MiB | 1 KiB–500 MiB |
| Single file read | 1 MiB | 256 B–10 MiB |
| Scan duration | 30 s | 100 ms–10 min |

Files over the read ceiling are skipped and counted in `limits.textFilesSkipped`; the report states that it was truncated rather than silently claiming full coverage.

## Reverse proxy profile (optional)

The app has no authentication. If more than one person must reach it, keep the Node process on loopback and put an authenticating TLS proxy in front.

Caddy example:

```caddyfile
ghostcheck.internal.example {
  basic_auth {
    reviewer $2a$14$REPLACE_WITH_A_REAL_HASH
  }
  reverse_proxy 127.0.0.1:3100
}
```

Add rate limiting and request-body limits at the proxy. The app sets `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and `Cross-Origin-Opener-Policy` on responses; keep the proxy from stripping them.

Do not expose the raw port. The API accepts local filesystem paths for scans; anyone who can call it can ask the server to read directories the server process can access. That is the intended power of a local tool and the reason it is not a public service.

## Operations

- **Cancellation**: the UI calls `/api/scans/{id}/cancel`; the analyzer checks the abort flag between stages and the scan ends as `cancelled`.
- **Timeout**: a scan that exceeds `maxDurationMs` fails with a bounded error; partial artifacts are not recorded as a report.
- **Startup recovery**: scans left `running` when the process died are marked `failed` at startup so the UI never shows a phantom in-progress scan.
- **ZIP cleanup**: uploaded archives and extraction directories are removed in a `finally` block whether the scan succeeds, fails, or is cancelled.
- **Upgrades**: stop the server, update the checkout, `npm ci`, `npm run build`, restart. SQLite migrations run at store initialization.

## Security checklist

- [ ] Bound to loopback or behind an authenticated proxy
- [ ] `GHOSTCHECK_DATA_DIR` on an encrypted volume if repositories are sensitive
- [ ] Data directory backed up and restore tested
- [ ] Disk usage monitored (reports contain source text and graph data)
- [ ] Dependency updates reviewed (`npm audit`)
- [ ] Proxy strips nothing from the security headers
- [ ] No public exposure of the raw port

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Server fails at startup with a `node:sqlite` error | Node too old | Use Node 24+ (`node -v`) |
| `/api/health` fails | Data directory not writable | Check `GHOSTCHECK_DATA_DIR` permissions |
| Local scan returns "Path does not exist" | Path resolved against the server's working directory | Use an absolute path on the server machine |
| ZIP upload returns 413 | Body above 100 MiB | Upload a smaller archive or scan from disk |
| Scan is much slower than expected | Large tree or Git history | Lower `maxFiles`, raise `maxDurationMs`, or disable Git history |
| Rescan button is unavailable | Repository came from an uploaded ZIP | Upload the archive again |
| Findings show `Semantic/LLM analysis: not run` | No semantic provider is configured in this build | Expected; deterministic rules only |
