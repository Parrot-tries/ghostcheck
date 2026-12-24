import type { ReactNode } from "react";
import Link from "next/link";
import { RULES } from "@ghostcheck/shared";
import { PageHeader, SeverityBadge } from "@/components/ui";

export const metadata = { title: "Documentation" };

const API_ROUTES: Array<{ method: string; path: string; purpose: string }> = [
  { method: "GET", path: "/api/health", purpose: "Service status, tool version, and database path." },
  { method: "GET", path: "/api/repos", purpose: "List repository records with scan counts." },
  { method: "POST", path: "/api/repos/:repoId/scan", purpose: "Start a new scan for a local repository record." },
  { method: "GET", path: "/api/scans?repoId=", purpose: "List scan records, optionally filtered by repository." },
  { method: "POST", path: "/api/scans", purpose: "Create a scan: JSON { path } for a local directory, or multipart file field for a ZIP archive." },
  { method: "GET", path: "/api/scans/:scanId", purpose: "Poll scan status, real progress, stage, error, and summary." },
  { method: "POST", path: "/api/scans/:scanId/cancel", purpose: "Request cancellation of a queued or running scan." },
  { method: "GET", path: "/api/scans/:scanId/report?download=1", purpose: "Download the complete ScanReport JSON." },
  { method: "POST", path: "/api/scans/:scanId/findings/:findingId/review", purpose: "Record accepted, rejected, or reset with optional note." },
  { method: "GET", path: "/api/scans/:scanId/patch", purpose: "Download a unified diff built from accepted automatic corrections; ?format=json returns details." },
  { method: "GET", path: "/api/compare?base=&target=", purpose: "Compare two completed scan reports by stable finding ID." },
  { method: "GET|PUT|DELETE", path: "/api/config", purpose: "Read, validate and persist, or reset dashboard scan defaults." },
];

export default function DocsPage(): ReactNode {
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow="Documentation"
        title="How GHOSTCHECK works"
        description="A concise operator guide for the implemented build. Anything not implemented is listed explicitly as a limitation rather than described as available."
        actions={
          <Link href="/onboarding" className="btn-primary">
            Start a scan
          </Link>
        }
      />

      <div className="space-y-6">
        <section className="panel p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-mist-100">Workflow</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-mist-300">
            <li>Add a repository on <Link href="/onboarding" className="link">New scan</Link>: a local directory path on the server machine, or a ZIP archive upload.</li>
            <li>Watch real progress on the scan page. The seven pipeline stages update SQLite as they run; cancellation stops processing before a report is saved.</li>
            <li>Inspect findings on the findings dashboard, open each finding to read the documented instruction, explanation, confidence basis, evidence list, and suggested correction.</li>
            <li>Use the instruction explorer for source snapshots and extracted instructions, and the repository graph for parsed relationships.</li>
            <li>Accept, reject, or reset findings with an optional note. Accepted findings with automatic corrections (for example a renamed path) are combined into a downloadable unified patch. Manual suggestions never generate automatic edits.</li>
            <li>Re-run the scan and use <Link href="/compare" className="link">Compare</Link> to see new, resolved, and persisting findings by stable ID.</li>
          </ol>
        </section>

        <section className="panel p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-mist-100">Rules in this build</h2>
          <p className="mt-1 text-sm text-mist-400">Every rule is deterministic. Findings are evidence-backed candidates for review, not automatic verdicts of error.</p>
          <div className="mt-4 space-y-3">
            {RULES.map((rule) => (
              <article key={rule.id} className="panel-subtle p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={rule.defaultSeverity} />
                  <code className="font-mono text-xs text-signal-soft">{rule.id}</code>
                </div>
                <h3 className="mt-2 text-sm font-semibold text-mist-100">{rule.title}</h3>
                <p className="mt-1 text-sm leading-6 text-mist-300">{rule.description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="panel p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-mist-100">Sources, limits and trust boundaries</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-mist-300">
            <li><span className="font-medium text-mist-200">Read-only analysis.</span> Repository files are treated as untrusted text. No repository script, package hook, build command, or Dockerfile is executed.</li>
            <li><span className="font-medium text-mist-200">No network access.</span> Scans do not fetch GitHub repositories, registries, or model APIs. Local directories are scanned on the server filesystem; Git metadata comes from local <code className="font-mono text-xs">git</code> commands if available.</li>
            <li><span className="font-medium text-mist-200">ZIP safety.</span> Uploads must have a PK signature and .zip name, are capped at 100 MiB compressed, and each entry is validated before extraction. Absolute paths, traversal segments, symlinks, encrypted entries, duplicates, oversized entries and archive bombs beyond the uncompressed caps are rejected. Extracted work directories and archives are deleted after the scan finishes.</li>
            <li><span className="font-medium text-mist-200">Limits.</span> The default scan budget is 5,000 files, 25 MiB listed, 1 MiB per text file, and 30 seconds. When a limit truncates files or instructions, the report records warnings and limit flags.</li>
            <li><span className="font-medium text-mist-200">Local single-user deployment.</span> This build has no authentication or multi-tenant isolation and is intended to run on localhost or a trusted private network. There is no fake login. Do not expose the server publicly without adding an authenticated reverse proxy.</li>
            <li><span className="font-medium text-mist-200">Git history.</span> Inspected only for local directory scans when enabled. Uploaded ZIP archives and non-Git directories produce an explicit &quot;not inspected&quot; status.</li>
          </ul>
        </section>

        <section className="panel p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-mist-100">CLI, CI and GitHub Action</h2>
          <p className="mt-2 text-sm leading-6 text-mist-300">After building the workspace, run the CLI from the product root with <code className="font-mono text-xs">node apps/cli/dist/index.js</code> or via <code className="font-mono text-xs">npm run cli --</code>. The root <code className="font-mono text-xs">action.yml</code> wraps the same CLI for GitHub Actions; inputs, outputs, SARIF upload and the direct CLI alternative are in <a href="https://github.com/Parrot-tries/ghostcheck/blob/main/docs/CI.md" className="link" rel="noreferrer">docs/CI.md</a>, and optional paid setup is described in <a href="https://github.com/Parrot-tries/ghostcheck/blob/main/COMMERCIAL.md" className="link" rel="noreferrer">COMMERCIAL.md</a>.</p>
          <pre className="code-block mt-3">{`ghostcheck scan <path> [--json] [--out report.json] [--db state.db]
                  [--config file.json] [--no-repo-config] [--no-git]
                  [--max-files N] [--max-duration-ms N] [--fail-on LEVEL]
                  [--zip] [--quiet] [--no-progress] [--no-color]
ghostcheck compare <base.json> <target.json> [--json]
ghostcheck explain <report.json> <findingId> [--json]
ghostcheck config [path] [--config file.json] [--json]
ghostcheck version`}</pre>
          <div className="mt-4 overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Exit code</th>
                  <th>Meaning</th>
                </tr>
              </thead>
              <tbody>
                <tr><td className="font-mono">0</td><td>Command succeeded and no finding met the --fail-on threshold (or --fail-on was not set).</td></tr>
                <tr><td className="font-mono">1</td><td>Runtime error, invalid report file, unknown finding ID, scan timeout, or unavailable path.</td></tr>
                <tr><td className="font-mono">2</td><td>Scan completed and at least one finding is at or above the --fail-on severity threshold. Reports are still written.</td></tr>
                <tr><td className="font-mono">64</td><td>Usage error: unknown command, bad flags, or invalid --fail-on value.</td></tr>
                <tr><td className="font-mono">130</td><td>Scan cancelled via SIGINT (Ctrl+C). No report is produced.</td></tr>
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs leading-5 text-mist-400">
            <code className="font-mono">--zip</code> marks a directory as already-extracted archive content: Git history is skipped. It does not extract an archive itself. The CLI does honor a repository&apos;s <code className="font-mono">.ghostcheck.json</code> before applying <code className="font-mono">--config</code> or scan flags.
          </p>
        </section>

        <section className="panel p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-mist-100">Configuration file</h2>
          <p className="mt-2 text-sm leading-6 text-mist-300">Place <code className="font-mono text-xs">.ghostcheck.json</code> at a repository root, or pass a JSON file with the same patch fields via <code className="font-mono text-xs">--config</code>. Unknown fields and unknown rule IDs are rejected.</p>
          <pre className="code-block mt-3">{`{
  "disabledRules": ["outdated-documentation"],
  "severityOverrides": { "path-missing": "CRITICAL" },
  "ignore": ["vendor/", "generated/**"],
  "maxFiles": 5000,
  "maxTotalBytes": 26214400,
  "maxFileBytes": 1048576,
  "maxDurationMs": 30000,
  "gitHistory": true
}`}</pre>
          <p className="mt-3 text-xs leading-5 text-mist-400">
            Dashboard scans start from the repository file when present, then apply the saved <Link href="/config" className="link">Configuration</Link> page settings as a patch (scalar fields and disabled rules override; ignore patterns are unioned; severity overrides merge with dashboard values taking precedence).
          </p>
        </section>

        <section className="panel p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-mist-100">HTTP API</h2>
          <p className="mt-1 text-sm text-mist-400">Route handlers validate inputs and return JSON errors with appropriate status codes. Responses are not cached.</p>
          <div className="mt-4 overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Method</th>
                  <th>Route</th>
                  <th>Purpose</th>
                </tr>
              </thead>
              <tbody>
                {API_ROUTES.map((route) => (
                  <tr key={`${route.method}-${route.path}`}>
                    <td className="whitespace-nowrap font-mono text-xs text-signal-soft">{route.method}</td>
                    <td className="break-all font-mono text-xs">{route.path}</td>
                    <td>{route.purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel border-amber-500/30 p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-mist-100">Known limitations and not-implemented features</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-mist-300">
            <li><span className="font-medium text-mist-200">Semantic/LLM analysis is not implemented.</span> Reports mark it <code className="font-mono text-xs">not_run</code>. No API key or model call exists in this build.</li>
            <li><span className="font-medium text-mist-200">GitHub integration is not implemented.</span> There is no OAuth flow, GitHub App, remote clone, or webhook. The provided GitHub Action example runs the local CLI after <code className="font-mono text-xs">actions/checkout</code>.</li>
            <li><span className="font-medium text-mist-200">Heuristic parsing.</span> Instruction extraction, manifest parsing and command matching cover common patterns (npm/yarn/pnpm/bun, pip/poetry/uv, Make, Docker, Cargo, Go, Maven, Gradle, .NET, Bundler, Composer) but are not full language parsers. Some mismatches will be false positives and confidence is not a calibrated probability.</li>
            <li><span className="font-medium text-mist-200">In-process job runner.</span> Scans run inside the Next.js server process. Interrupted jobs are marked failed on the next server start. This is not a durable distributed queue.</li>
            <li><span className="font-medium text-mist-200">Patch export only.</span> GHOSTCHECK never applies a patch to the repository. It exports a unified diff from the stored instruction snapshots for the operator to review and apply with standard tools. Manual suggestions and overlapping edits are skipped and reported in the JSON patch details.</li>
            <li><span className="font-medium text-mist-200">Single-user local-first storage.</span> SQLite via <code className="font-mono text-xs">node:sqlite</code>; no accounts, roles, authentication, or shared multi-tenant deployment.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
