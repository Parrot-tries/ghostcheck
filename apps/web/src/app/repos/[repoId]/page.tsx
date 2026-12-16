import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getStore } from "@/lib/server";
import { EmptyState, PageHeader, StatusBadge, formatDateTime } from "@/components/ui";
import { RescanButton } from "@/components/RescanButton";

export const dynamic = "force-dynamic";

export default async function RepoDetailPage({ params }: { params: Promise<{ repoId: string }> }): Promise<ReactNode> {
  const { repoId } = await params;
  const store = getStore();
  const repo = store.getRepo(repoId);
  if (!repo) notFound();
  const scans = store.listScans({ repoId, limit: 100 });
  const completed = scans.filter((scan) => scan.status === "completed");
  return (
    <div>
      <PageHeader
        eyebrow="Repository"
        title={repo.name}
        description={
          repo.sourceType === "local"
            ? `Local directory: ${repo.sourceUri ?? "(not recorded)"}`
            : "Uploaded ZIP archive. Source URI is not retained; the archive is deleted after each scan."
        }
        actions={<RescanButton repoId={repo.id} disabled={repo.sourceType !== "local" || !repo.sourceUri} />}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="panel p-4">
          <p className="text-xs uppercase tracking-wider text-mist-400">Source type</p>
          <p className="mt-1.5 font-mono text-sm text-mist-100">{repo.sourceType}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs uppercase tracking-wider text-mist-400">Created</p>
          <p className="mt-1.5 text-sm text-mist-100">{formatDateTime(repo.createdAt)}</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs uppercase tracking-wider text-mist-400">Completed scans</p>
          <p className="mt-1.5 text-sm text-mist-100">
            {completed.length} of {scans.length}
          </p>
        </div>
      </div>

      <section className="panel p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-mist-100">Scan history</h2>
          {completed.length >= 2 ? (
            <Link href="/compare" className="btn-ghost">
              Compare scans
            </Link>
          ) : null}
        </div>
        {scans.length === 0 ? (
          <EmptyState title="No scans recorded" description="This repository has no scan records yet." />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Scan</th>
                  <th>Status</th>
                  <th>Progress</th>
                  <th>Findings</th>
                  <th>Created</th>
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {scans.map((scan) => (
                  <tr key={scan.id}>
                    <td className="font-mono text-xs">{scan.id}</td>
                    <td>
                      <StatusBadge status={scan.status} />
                    </td>
                    <td className="tabular-nums">{Math.round(scan.progress)}%</td>
                    <td>{scan.summary ? scan.summary.findings : "—"}</td>
                    <td className="whitespace-nowrap text-xs text-mist-400">{formatDateTime(scan.createdAt)}</td>
                    <td className="text-right">
                      <Link href={`/scans/${scan.id}`} className="link text-sm">
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
