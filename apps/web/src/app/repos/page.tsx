import type { ReactNode } from "react";
import Link from "next/link";
import { getStore } from "@/lib/server";
import { EmptyState, PageHeader, formatDateTime } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Repositories" };

export default function ReposPage(): ReactNode {
  const store = getStore();
  const repos = store.listRepos();
  return (
    <div>
      <PageHeader
        eyebrow="Repositories"
        title="Tracked repositories"
        description="Each repository record groups scans of the same local directory or uploaded archive name. Records are created only when a real scan is requested."
        actions={
          <Link href="/onboarding" className="btn-primary">
            New scan
          </Link>
        }
      />
      {repos.length === 0 ? (
        <EmptyState
          title="No repositories tracked"
          description="Run a local directory scan or upload a ZIP archive. Repository records and their scan history will appear here."
          action={
            <Link href="/onboarding" className="btn-primary">
              Add a repository
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {repos.map((repo) => (
            <Link key={repo.id} href={`/repos/${repo.id}`} className="panel block p-5 transition-colors hover:border-ink-600">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold text-mist-100">{repo.name}</h2>
                  <p className="mt-1 truncate font-mono text-xs text-mist-400" title={repo.sourceUri ?? undefined}>
                    {repo.sourceType === "local" ? (repo.sourceUri ?? "local directory") : "uploaded ZIP archive"}
                  </p>
                </div>
                <span className="chip shrink-0">{repo.sourceType}</span>
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 text-xs text-mist-400">
                <div>
                  <dt>Scans</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-mist-200">{repo.scanCount}</dd>
                </div>
                <div>
                  <dt>Created</dt>
                  <dd className="mt-0.5 text-mist-200">{formatDateTime(repo.createdAt)}</dd>
                </div>
                <div>
                  <dt>Last scan</dt>
                  <dd className="mt-0.5 text-mist-200">{formatDateTime(repo.lastScanAt)}</dd>
                </div>
              </dl>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
