import type { ReactNode } from "react";
import Link from "next/link";
import { getStore } from "@/lib/server";
import { EmptyState, PageHeader, StatusBadge, formatDateTime } from "@/components/ui";
import { RetentionPanel } from "@/components/RetentionPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Scan history" };

export default function HistoryPage(): ReactNode {
  const store = getStore();
  const scans = store.listScans({ limit: 200 });
  const completed = scans.filter((scan) => scan.status === "completed");
  const defaultBase = completed[1]?.id ?? "";
  const defaultTarget = completed[0]?.id ?? "";
  return (
    <div>
      <PageHeader
        eyebrow="Scan history"
        title="Every scan on this instance"
        description="Newest scans first, read directly from SQLite. Results are real scan records; failed or cancelled scans never display findings."
        actions={
          <Link href="/onboarding" className="btn-primary">
            New scan
          </Link>
        }
      />

      <RetentionPanel />

      <section className="panel mb-6 p-5">
        <h2 className="text-base font-semibold text-mist-100">Compare two completed scans</h2>
        {completed.length < 2 ? (
          <p className="mt-2 text-sm leading-6 text-mist-300">
            At least two completed scans are needed to compare findings. Currently {completed.length} completed scan{completed.length === 1 ? " is" : "s are"} stored.
          </p>
        ) : (
          <form method="GET" action="/compare" className="mt-4 grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
            <div>
              <label htmlFor="base" className="label">
                Base scan (older)
              </label>
              <select id="base" name="base" defaultValue={defaultBase} className="input font-mono text-xs">
                {completed.map((scan) => (
                  <option key={scan.id} value={scan.id}>
                    {scan.id} · {scan.repoName} · {formatDateTime(scan.createdAt)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="target" className="label">
                Target scan (newer)
              </label>
              <select id="target" name="target" defaultValue={defaultTarget} className="input font-mono text-xs">
                {completed.map((scan) => (
                  <option key={scan.id} value={scan.id}>
                    {scan.id} · {scan.repoName} · {formatDateTime(scan.createdAt)}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn-primary">
              Compare scans
            </button>
          </form>
        )}
      </section>

      {scans.length === 0 ? (
        <EmptyState
          title="No scans recorded"
          description="Run a local directory scan or upload a ZIP archive to build scan history."
          action={
            <Link href="/onboarding" className="btn-primary">
              Start a scan
            </Link>
          }
        />
      ) : (
        <div className="panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Scan</th>
                  <th>Repository</th>
                  <th>Source</th>
                  <th>Status</th>
                  <th>Findings</th>
                  <th>Created</th>
                  <th>Completed</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {scans.map((scan) => (
                  <tr key={scan.id}>
                    <td className="whitespace-nowrap font-mono text-xs">
                      <Link href={`/scans/${scan.id}`} className="link">
                        {scan.id}
                      </Link>
                    </td>
                    <td>
                      <Link href={`/repos/${scan.repoId}`} className="font-medium text-mist-100 hover:text-signal-soft">
                        {scan.repoName}
                      </Link>
                    </td>
                    <td>
                      <span className="chip">{scan.sourceType}</span>
                    </td>
                    <td>
                      <StatusBadge status={scan.status} />
                      {scan.error ? <p className="mt-1 max-w-xs text-xs text-red-300">{scan.error}</p> : null}
                    </td>
                    <td className="tabular-nums">{scan.summary ? scan.summary.findings : "—"}</td>
                    <td className="whitespace-nowrap text-xs text-mist-400">{formatDateTime(scan.createdAt)}</td>
                    <td className="whitespace-nowrap text-xs text-mist-400">{formatDateTime(scan.completedAt)}</td>
                    <td className="whitespace-nowrap text-right">
                      <div className="flex justify-end gap-3">
                        <Link href={`/scans/${scan.id}`} className="link text-sm">
                          Overview
                        </Link>
                        {scan.status === "completed" ? (
                          <>
                            <Link href={`/scans/${scan.id}/findings`} className="link text-sm">
                              Findings
                            </Link>
                            <a href={`/api/scans/${scan.id}/report?download=1`} className="link text-sm">
                              JSON
                            </a>
                          </>
                        ) : null}
                      </div>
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
