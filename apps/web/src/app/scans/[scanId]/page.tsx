import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SEVERITY_ORDER } from "@ghostcheck/shared";
import { getStore } from "@/lib/server";
import { EmptyState, PageHeader, SeverityBadge, StatCard, formatBytes, formatDateTime, formatDuration } from "@/components/ui";
import { ScanMonitor } from "@/components/ScanMonitor";
import { ScanTabs } from "@/components/ScanTabs";

export const dynamic = "force-dynamic";

export default async function ScanOverviewPage({ params }: { params: Promise<{ scanId: string }> }): Promise<ReactNode> {
  const { scanId } = await params;
  const store = getStore();
  const scan = store.getScan(scanId);
  if (!scan) notFound();
  const report = scan.status === "completed" ? store.getReport(scanId) : null;

  return (
    <div>
      <PageHeader
        eyebrow="Scan"
        title={scan.repoName}
        description={`Scan ${scan.id} · source ${scan.sourceType}${scan.sourceUri ? ` · ${scan.sourceUri}` : ""} · created ${formatDateTime(scan.createdAt)}`}
        actions={
          <>
            <Link href={`/repos/${scan.repoId}`} className="btn-ghost">
              Repository
            </Link>
            {report ? (
              <>
                <a href={`/api/scans/${scan.id}/report?download=1`} className="btn-ghost">
                  Download JSON report
                </a>
                <a href={`/api/scans/${scan.id}/report?format=sarif&download=1`} className="btn-ghost">
                  Download SARIF
                </a>
                <Link href={`/scans/${scan.id}/findings`} className="btn-primary">
                  Review findings
                </Link>
              </>
            ) : null}
          </>
        }
      />
      <ScanTabs scanId={scan.id} active="overview" completed={Boolean(report)} findingsCount={report?.summary.findings ?? 0} />
      <ScanMonitor initialScan={scan} />

      {!report ? (
        <div className="mt-6">
          {scan.status === "failed" ? (
            <EmptyState title="Scan failed" description={scan.error ?? "The scan ended without a report. Check the error above and start a new scan."} action={<Link href="/onboarding" className="btn-primary">Start another scan</Link>} />
          ) : scan.status === "cancelled" ? (
            <EmptyState title="Scan cancelled" description="Cancellation was requested and processing stopped before a report was produced." action={<Link href={`/repos/${scan.repoId}`} className="btn-ghost">Back to repository</Link>} />
          ) : (
            <div className="panel p-5 text-sm text-mist-300">Results and report navigation will appear here when the scan completes.</div>
          )}
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Files scanned" value={report.summary.filesScanned} hint={`${formatBytes(report.summary.totalBytes)} listed · duration ${formatDuration(report.durationMs)}`} />
            <StatCard label="Instructions extracted" value={report.summary.instructions} hint={`${report.summary.instructionFiles} instruction files`} />
            <StatCard label="Findings" value={report.summary.findings} hint={SEVERITY_ORDER.map((severity) => `${report.summary.findingsBySeverity[severity]} ${severity.toLowerCase()}`).join(" · ")} />
            <StatCard
              label="Git history"
              value={report.git.enabled ? `${report.git.commitsInspected} commits` : "Not inspected"}
              hint={report.git.enabled ? `${report.git.deletedPathCount} deletions · ${report.git.renamedPathCount} renames` : report.git.reason ?? "Unavailable for this source"}
            />
          </div>

          {report.findings.length > 0 ? (
            <section className="panel p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-mist-100">Findings by severity</h2>
                <Link href={`/scans/${scan.id}/findings`} className="link text-sm">
                  Open findings dashboard
                </Link>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {SEVERITY_ORDER.map((severity) => (
                  <Link
                    key={severity}
                    href={`/scans/${scan.id}/findings?severity=${severity}`}
                    className="panel-subtle flex items-center justify-between p-3 transition-colors hover:border-ink-600"
                  >
                    <SeverityBadge severity={severity} />
                    <span className="text-xl font-semibold tabular-nums text-mist-100">{report.summary.findingsBySeverity[severity]}</span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="panel p-5">
              <h2 className="text-base font-semibold text-mist-100">Repository intelligence</h2>
              <dl className="mt-4 space-y-3 text-sm">
                <div>
                  <dt className="text-xs uppercase tracking-wider text-mist-400">Ecosystems</dt>
                  <dd className="mt-1 text-mist-200">{report.facts.ecosystems.length > 0 ? report.facts.ecosystems.join(", ") : "None detected"}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-mist-400">Manifests</dt>
                  <dd className="mt-1 font-mono text-xs text-mist-200">{report.facts.manifests.map((item) => item.path).join(", ") || "None detected"}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-mist-400">Lockfiles</dt>
                  <dd className="mt-1 font-mono text-xs text-mist-200">{report.facts.lockfiles.join(", ") || "None detected"}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-mist-400">Frameworks</dt>
                  <dd className="mt-1 text-mist-200">
                    {report.facts.frameworks.length > 0
                      ? report.facts.frameworks.map((item) => `${item.name} (${item.evidence.slice(0, 2).join("; ")})`).join(", ")
                      : "None detected"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-mist-400">Package managers</dt>
                  <dd className="mt-1 text-mist-200">
                    {report.facts.packageManagers.length > 0
                      ? report.facts.packageManagers.map((item) => `${item.name} (${item.evidence.slice(0, 2).join("; ")})`).join(", ")
                      : "None detected"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-mist-400">Build tools</dt>
                  <dd className="mt-1 text-mist-200">{report.facts.buildTools.length > 0 ? report.facts.buildTools.map((item) => item.name).join(", ") : "None detected"}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-mist-400">Environment requirements</dt>
                  <dd className="mt-1 text-mist-200">
                    {report.facts.envRequirements.length > 0
                      ? report.facts.envRequirements.map((item) => `${item.name} ${item.version ?? ""} (${item.evidence})`).join("; ")
                      : "None detected"}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="panel p-5">
              <h2 className="text-base font-semibold text-mist-100">Pipeline steps</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>Step</th>
                      <th>Status</th>
                      <th className="text-right">Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.steps.map((step, index) => (
                      <tr key={`${step.name}-${index}`}>
                        <td>
                          <p className="text-mist-100">{step.name}</p>
                          {step.detail ? <p className="mt-0.5 text-xs leading-5 text-mist-400">{step.detail}</p> : null}
                        </td>
                        <td className="font-mono text-xs">{step.status}</td>
                        <td className="whitespace-nowrap text-right font-mono text-xs tabular-nums">{step.durationMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <section className="panel p-5">
            <h2 className="text-base font-semibold text-mist-100">Checks that did not run, and limits</h2>
            <ul className="mt-3 space-y-2 text-sm leading-6 text-mist-300">
              <li>
                <span className="font-medium text-mist-200">Semantic/LLM analysis:</span> {report.semantic.reason}
              </li>
              <li>
                <span className="font-medium text-mist-200">Limits applied:</span> max {report.limits.maxFiles} files, {formatBytes(report.limits.maxTotalBytes)} total,{" "}
                {formatBytes(report.limits.maxFileBytes)} per text file, {report.limits.maxDurationMs} ms budget. Text files skipped: {report.limits.textFilesSkipped};
                symlinks skipped: {report.limits.symlinksSkipped}.
              </li>
              {report.limits.warnings.map((warning, index) => (
                <li key={index} className="rounded-md border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-amber-100/90">
                  {warning}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
