import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Severity, VerificationStatus } from "@ghostcheck/shared";
import { RULES, SEVERITY_ORDER } from "@ghostcheck/shared";
import { getStore } from "@/lib/server";
import { EmptyState, PageHeader, SeverityBadge, VerificationBadge, formatDateTime, getParam } from "@/components/ui";
import { ScanTabs } from "@/components/ScanTabs";

export const dynamic = "force-dynamic";

const STATUSES: VerificationStatus[] = ["unverified", "accepted", "rejected"];

export default async function FindingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ scanId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactNode> {
  const { scanId } = await params;
  const query = await searchParams;
  const store = getStore();
  const scan = store.getScan(scanId);
  if (!scan) notFound();
  const report = store.getReport(scanId);

  if (!report) {
    return (
      <div>
        <PageHeader eyebrow="Findings" title={scan.repoName} description="This scan does not have a completed report yet." />
        <ScanTabs scanId={scan.id} active="overview" completed={false} findingsCount={0} />
        <EmptyState
          title={scan.status === "failed" ? "Scan failed" : scan.status === "cancelled" ? "Scan cancelled" : "Scan still in progress"}
          description={scan.error ?? "Findings become available after the scan completes successfully."}
          action={<Link href={`/scans/${scan.id}`} className="btn-primary">Back to scan status</Link>}
        />
      </div>
    );
  }

  const severity = getParam(query.severity);
  const rule = getParam(query.rule);
  const status = getParam(query.status);
  const q = getParam(query.q).trim();
  const all = report.findings;
  const counts = {
    CRITICAL: all.filter((item) => item.severity === "CRITICAL").length,
    WARNING: all.filter((item) => item.severity === "WARNING").length,
    NOTICE: all.filter((item) => item.severity === "NOTICE").length,
    INFORMATION: all.filter((item) => item.severity === "INFORMATION").length,
  };
  const statusCounts: Record<VerificationStatus, number> = {
    unverified: all.filter((item) => item.verificationStatus === "unverified").length,
    accepted: all.filter((item) => item.verificationStatus === "accepted").length,
    rejected: all.filter((item) => item.verificationStatus === "rejected").length,
  };
  const needle = q.toLowerCase();
  const filtered = all.filter((item) => {
    if (severity && item.severity !== severity) return false;
    if (rule && item.ruleId !== rule) return false;
    if (status && item.verificationStatus !== status) return false;
    if (needle) {
      const haystack = `${item.id} ${item.title} ${item.explanation} ${item.filePath} ${item.originalText} ${item.ruleId}`.toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });

  const buildQuery = (patch: Record<string, string>): string => {
    const next = new URLSearchParams();
    const current: Record<string, string> = { severity, rule, status, q };
    for (const [key, value] of Object.entries({ ...current, ...patch })) {
      if (value) next.set(key, value);
    }
    const text = next.toString();
    return text ? `?${text}` : "";
  };

  return (
    <div>
      <PageHeader
        eyebrow="Findings dashboard"
        title={scan.repoName}
        description={`Scan ${report.scanId} · completed ${formatDateTime(report.generatedAt)} · all findings come from deterministic rules over this scan snapshot.`}
        actions={
          <>
            <a href={`/api/scans/${scan.id}/report?download=1`} className="btn-ghost">
              JSON report
            </a>
            <a href={`/api/scans/${scan.id}/patch`} className="btn-ghost">
              Export patch
            </a>
          </>
        }
      />
      <ScanTabs scanId={scan.id} active="findings" completed={true} findingsCount={all.length} />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {SEVERITY_ORDER.map((level) => (
          <Link
            key={level}
            href={buildQuery({ severity: severity === level ? "" : level })}
            className={`panel p-4 transition-colors hover:border-ink-600 ${severity === level ? "border-signal/60 ring-1 ring-signal/30" : ""}`}
            aria-label={`Filter by ${level} severity`}
          >
            <div className="flex items-center justify-between gap-2">
              <SeverityBadge severity={level} />
              <span className="text-2xl font-semibold tabular-nums text-mist-100">{counts[level]}</span>
            </div>
            <p className="mt-2 text-xs text-mist-400">Click to {severity === level ? "clear the severity filter" : "filter by this severity"}</p>
          </Link>
        ))}
      </div>

      <form method="GET" action={`/scans/${scan.id}/findings`} className="panel mb-5 grid gap-4 p-4 md:grid-cols-[1fr_170px_220px_170px_auto] md:items-end">
        <div>
          <label htmlFor="q" className="label">
            Search findings
          </label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Title, path, explanation, text…" className="input" />
        </div>
        <div>
          <label htmlFor="severity" className="label">
            Severity
          </label>
          <select id="severity" name="severity" defaultValue={severity} className="input">
            <option value="">All severities</option>
            {SEVERITY_ORDER.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="rule" className="label">
            Rule
          </label>
          <select id="rule" name="rule" defaultValue={rule} className="input">
            <option value="">All rules</option>
            {RULES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.id}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="status" className="label">
            Review status
          </label>
          <select id="status" name="status" defaultValue={status} className="input">
            <option value="">All statuses</option>
            {STATUSES.map((item) => (
              <option key={item} value={item}>
                {item} ({statusCounts[item]})
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <button type="submit" className="btn-primary">
            Apply
          </button>
          <Link href={`/scans/${scan.id}/findings`} className="btn-ghost">
            Reset
          </Link>
        </div>
      </form>

      <p className="mb-3 text-sm text-mist-400" aria-live="polite">
        Showing {filtered.length} of {all.length} findings · {statusCounts.accepted} accepted · {statusCounts.rejected} rejected · {statusCounts.unverified} unverified
      </p>

      {all.length === 0 ? (
        <EmptyState title="No findings" description="No deterministic rule produced a finding for this snapshot. This does not prove the instructions are complete or semantically accurate; it means the enabled rules found no evidence-backed issues." />
      ) : filtered.length === 0 ? (
        <EmptyState title="No findings match these filters" description="Adjust the search text, severity, rule, or review status filter." action={<Link href={`/scans/${scan.id}/findings`} className="btn-ghost">Clear filters</Link>} />
      ) : (
        <div className="panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Finding</th>
                  <th>Location</th>
                  <th>Confidence</th>
                  <th>Review</th>
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((finding) => (
                  <tr key={finding.id} className="hover:bg-ink-850/40">
                    <td>
                      <SeverityBadge severity={finding.severity as Severity} />
                    </td>
                    <td className="max-w-md">
                      <Link href={`/scans/${scan.id}/findings/${finding.id}`} className="font-medium text-mist-100 hover:text-signal-soft">
                        {finding.title}
                      </Link>
                      <p className="mt-1 font-mono text-[11px] text-mist-400">
                        {finding.ruleId} · {finding.id}
                      </p>
                    </td>
                    <td>
                      <p className="break-all font-mono text-xs text-mist-200">{finding.filePath}</p>
                      <p className="font-mono text-[11px] text-mist-400">
                        line {finding.lineStart}
                        {finding.lineEnd !== finding.lineStart ? `–${finding.lineEnd}` : ""}
                      </p>
                    </td>
                    <td>
                      <span className="chip">{finding.confidence.level}</span>
                    </td>
                    <td>
                      <VerificationBadge status={finding.verificationStatus} />
                    </td>
                    <td className="text-right">
                      <Link href={`/scans/${scan.id}/findings/${finding.id}`} className="link text-sm">
                        Inspect
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
