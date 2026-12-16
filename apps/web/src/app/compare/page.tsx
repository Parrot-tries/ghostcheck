import type { ReactNode } from "react";
import Link from "next/link";
import { compareReports } from "@ghostcheck/analyzer";
import type { Finding } from "@ghostcheck/shared";
import { getStore } from "@/lib/server";
import { EmptyState, PageHeader, SeverityBadge, VerificationBadge, formatDateTime, getParam } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Compare scans" };

function FindingList({
  title,
  description,
  findings,
  linkScanId,
  emptyText,
}: {
  title: string;
  description: string;
  findings: Finding[];
  linkScanId: string;
  emptyText: string;
}): ReactNode {
  return (
    <section className="panel p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-mist-100">{title}</h2>
          <p className="mt-0.5 text-xs leading-5 text-mist-400">{description}</p>
        </div>
        <span className="text-2xl font-semibold tabular-nums text-mist-100">{findings.length}</span>
      </div>
      {findings.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-ink-700 px-4 py-5 text-sm text-mist-400">{emptyText}</p>
      ) : (
        <ul className="mt-4 space-y-2.5">
          {findings.map((finding) => (
            <li key={finding.id} className="panel-subtle p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <SeverityBadge severity={finding.severity} />
                <span className="chip">{finding.ruleId}</span>
                <VerificationBadge status={finding.verificationStatus} />
                <span className="font-mono text-[11px] text-mist-400">{finding.id}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-mist-100">{finding.title}</p>
                  <p className="mt-0.5 break-all font-mono text-xs text-mist-300">
                    {finding.filePath}:{finding.lineStart}
                    {finding.lineEnd !== finding.lineStart ? `–${finding.lineEnd}` : ""}
                  </p>
                </div>
                <Link href={`/scans/${linkScanId}/findings/${finding.id}`} className="link shrink-0 text-sm">
                  Inspect finding
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactNode> {
  const query = await searchParams;
  const store = getStore();
  const completed = store.listScans({ limit: 200 }).filter((scan) => scan.status === "completed");
  const defaultBase = completed[1]?.id ?? "";
  const defaultTarget = completed[0]?.id ?? "";
  const baseId = getParam(query.base) || defaultBase;
  const targetId = getParam(query.target) || defaultTarget;
  const base = baseId ? store.getReport(baseId) : null;
  const target = targetId ? store.getReport(targetId) : null;
  const baseRecord = baseId ? store.getScan(baseId) : null;
  const targetRecord = targetId ? store.getScan(targetId) : null;
  const same = Boolean(baseId && targetId && baseId === targetId);
  const comparison = base && target && !same ? compareReports(base, target) : null;
  const crossRepo = base && target ? base.repoName !== target.repoName : false;

  return (
    <div>
      <PageHeader
        eyebrow="Scan comparison"
        title="Compare finding sets"
        description="Matches scans by stable finding ID (rule + instruction file + canonical subject), so line-number shifts do not create false new findings. Review status shown for persisting findings comes from the target scan."
      />

      {completed.length < 2 ? (
        <EmptyState
          title="Two completed scans are required"
          description={`This instance has ${completed.length} completed scan${completed.length === 1 ? "" : "s"}. Run the same repository twice, for example before and after editing an instruction file.`}
          action={
            <Link href="/onboarding" className="btn-primary">
              Start a scan
            </Link>
          }
        />
      ) : (
        <>
          <form method="GET" action="/compare" className="panel mb-6 grid gap-4 p-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
            <div>
              <label htmlFor="base" className="label">
                Base scan
              </label>
              <select id="base" name="base" defaultValue={baseId} className="input font-mono text-xs">
                {completed.map((scan) => (
                  <option key={scan.id} value={scan.id}>
                    {scan.id} · {scan.repoName} · {formatDateTime(scan.createdAt)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="target" className="label">
                Target scan
              </label>
              <select id="target" name="target" defaultValue={targetId} className="input font-mono text-xs">
                {completed.map((scan) => (
                  <option key={scan.id} value={scan.id}>
                    {scan.id} · {scan.repoName} · {formatDateTime(scan.createdAt)}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn-primary">
              Compare
            </button>
          </form>

          {same ? (
            <div role="alert" className="panel border-amber-500/40 p-5 text-sm text-amber-100">
              Base and target are the same scan ({baseId}). Choose two different completed scans to see new, resolved, and persisting findings.
            </div>
          ) : !base || !target ? (
            <EmptyState
              title="Selected reports are unavailable"
              description="One or both selected scan IDs do not have a completed report in the database. Choose scans from the selectors above."
            />
          ) : comparison ? (
            <div className="space-y-6">
              {crossRepo ? (
                <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-100">
                  These scans belong to different repositories ({base.repoName} vs {target.repoName}). Stable finding IDs can collide across unrelated repositories, so interpret new and resolved counts carefully.
                </p>
              ) : null}
              <section className="panel p-5">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="panel-subtle p-4">
                    <p className="text-xs uppercase tracking-wider text-mist-400">Base scan</p>
                    <p className="mt-1 break-all font-mono text-xs text-mist-100">{base.scanId}</p>
                    <p className="mt-1 text-sm text-mist-300">{base.repoName}</p>
                    <p className="text-xs text-mist-400">{formatDateTime(base.generatedAt)}</p>
                    <Link href={`/scans/${base.scanId}`} className="link mt-2 inline-block text-sm">
                      Open base scan
                    </Link>
                  </div>
                  <div className="panel-subtle p-4">
                    <p className="text-xs uppercase tracking-wider text-mist-400">Target scan</p>
                    <p className="mt-1 break-all font-mono text-xs text-mist-100">{target.scanId}</p>
                    <p className="mt-1 text-sm text-mist-300">{target.repoName}</p>
                    <p className="text-xs text-mist-400">{formatDateTime(target.generatedAt)}</p>
                    <Link href={`/scans/${target.scanId}`} className="link mt-2 inline-block text-sm">
                      Open target scan
                    </Link>
                  </div>
                  <div className="panel-subtle p-4">
                    <p className="text-xs uppercase tracking-wider text-mist-400">Delta</p>
                    <p className="mt-1 text-sm text-mist-200">
                      {comparison.counts.new} new · {comparison.counts.resolved} resolved · {comparison.counts.persisting} persisting
                    </p>
                    <p className="mt-2 text-xs leading-5 text-mist-400">
                      New = in target only. Resolved = in base only. Persisting = in both. Findings are compared deterministically; this is not a quality score.
                    </p>
                  </div>
                </div>
                <p className="mt-4 text-sm leading-6 text-mist-300">{comparison.summary}</p>
              </section>

              <FindingList
                title="New findings"
                description="Present in the target scan but not the base scan."
                findings={comparison.newFindings}
                linkScanId={target.scanId}
                emptyText="No new findings appeared in the target scan."
              />
              <FindingList
                title="Resolved findings"
                description="Present in the base scan but absent from the target scan."
                findings={comparison.resolvedFindings}
                linkScanId={base.scanId}
                emptyText="No findings from the base scan disappeared in the target scan."
              />
              <FindingList
                title="Persisting findings"
                description="Present in both scans. Review status reflects the target scan."
                findings={comparison.persistingFindings}
                linkScanId={target.scanId}
                emptyText="No findings persist across both scans."
              />
            </div>
          ) : null}
        </>
      )}
      {baseRecord && targetRecord && completed.length < 2 ? null : null}
    </div>
  );
}
