# Security Policy

## Supported versions

Security fixes target the current `0.1.x` line. There is no long-term support branch.

## Reporting a vulnerability

Use a private GitHub security advisory on the published repository. If advisories are unavailable, contact the maintainer through the GitHub profile associated with the repository. Do not open a public issue for an unfixed vulnerability.

Include the affected version or commit, a minimal reproduction, observed behavior, and platform/Node versions. Do not attach confidential repository contents; use a synthetic reproduction.

## Security model

GHOSTCHECK is a **single-user, local-first** application.

- The web server binds to `127.0.0.1:3100`.
- There is no authentication, authorization, account system, or tenant isolation.
- The API accepts a local filesystem path and reads it with the server process's permissions. That is its purpose, and the reason it must not be exposed publicly.
- Repositories and uploaded archives are treated as untrusted data. No repository code is executed, no package install runs, and no Git remote is contacted.

## Implemented controls

- Loopback default for the server script; deployment docs describe an authenticated reverse-proxy profile for shared use.
- Response headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy` restrictions, `Cross-Origin-Opener-Policy: same-origin`; `X-Powered-By` disabled.
- ZIP uploads: PK signature check, 100 MiB body limit, 5,000-entry ceiling, 250 MiB uncompressed ceiling, 100 MiB per-entry ceiling, absolute-path/drive/traversal/duplicate/Windows-invalid-name rejection, symlink rejection, extraction containment checks.
- Uploaded archives and extraction directories are removed in `finally`, including failure and cancellation paths.
- Ingestion ceilings: file count, total bytes, per-file bytes, wall-clock duration. Skips and truncation are reported.
- SQLite access uses prepared statements with bound parameters.
- Git inspection uses `execFile("git", [...])` without a shell; arguments are fixed flags and validated paths.
- Patch generation writes a diff; it does not modify the scanned repository. Snapshot content and line ranges are used.
- Instruction text is rendered through React escaping; report downloads are JSON.
- Config and request bodies are validated with zod or explicit type checks; unknown keys are rejected.
- Review notes are length-bounded and stored as data.
- Scan errors are bounded before persistence and display.
- No secrets are required or read from the environment beyond data paths.

## Known limitations

- **No authentication or CSRF protection.** Any local process or web page able to reach `127.0.0.1:3100` may be able to trigger requests. Use a proxy with authentication and network restrictions for anything shared.
- **Local path read.** A caller who can reach the API can request scans of directories the server can read. Restrict access at the host/network layer.
- **No sandbox.** Parser and filesystem operations run in-process. A hostile filesystem (FIFOs, device files, gigantic trees) can affect availability; the ceilings reduce but do not eliminate this.
- **ZIP decompression limits are metadata-based.** A crafted archive can still consume resources up to the configured ceilings.
- **Git inspection runs the local `git` binary.** It is invoked without a shell, but a compromised `git` on PATH is outside the app's control.
- **No encryption at rest.** SQLite, reports, and instruction snapshots are plain files.
- **Reports contain repository content.** Treat `GHOSTCHECK_DATA_DIR` as sensitive.
- **No rate limiting.** A local user can queue scans.
- **No independent security audit.** Treat the MVP accordingly.

## Dependency practice

- Node dependencies are locked in `package-lock.json`.
- Run `npm audit` and review updates deliberately; rerun build, unit tests, and browser tests after updates.
- Security-relevant fixes are recorded in `CHANGELOG.md` once available.
