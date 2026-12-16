import type { ReactNode } from "react";
import Link from "next/link";
import { RULES, SEVERITY_ORDER } from "@ghostcheck/shared";
import { getStore } from "@/lib/server";
import { EmptyState, PageHeader, StatCard, StatusBadge, formatDateTime } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = { title: "Workspace" };

export default function OverviewPage(): ReactNode {
  const store = getStore();
  const repos = store.listRepos();
  const scans = store.listScans({ limit: 8 });
  const completedSummaries = scans.filter((scan) => scan.status === "completed" && scan.summary);
  const latestCompleted = completedSummaries[0] ?? null;
  const recent = scans.slice(0, 6);

  return (
    <div className="space-y-14">
      <section className="grid gap-10 pt-4 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-ink-700 bg-ink-900/80 px-3 py-1 text-xs font-medium text-mist-300">
            <span className="h-1.5 w-1.5 rounded-full bg-signal" aria-hidden="true" />
            Repository intelligence for AI coding agents
          </p>
          <h1 className="mt-5 text-4xl font-semibold leading-[1.08] tracking-tight text-mist-100 sm:text-5xl lg:text-6xl">
            Your AI deserves <span className="text-signal-soft">accurate instructions.</span>
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-mist-300">
            GHOSTCHECK compares the instructions in <code className="font-mono text-sm text-mist-200">AGENTS.md</code>,{" "}
            <code className="font-mono text-sm text-mist-200">CLAUDE.md</code>, README files and contributor docs against what actually exists in
            your repository: files, manifests, lockfiles, frameworks, scripts and Git history.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link href="/onboarding" className="btn-primary px-4 py-2.5">
              Scan a repository
            </Link>
            <Link href="/docs" className="btn-ghost px-4 py-2.5">
              Read how it works
            </Link>
          </div>
          <dl className="mt-8 grid max-w-xl grid-cols-3 gap-3 text-sm">
            <div className="panel-subtle p-3">
              <dt className="text-xs text-mist-400">Repositories tracked</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums text-mist-100">{repos.length}</dd>
            </div>
            <div className="panel-subtle p-3">
              <dt className="text-xs text-mist-400">Recent scans loaded</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums text-mist-100">{scans.length}</dd>
            </div>
            <div className="panel-subtle p-3">
              <dt className="text-xs text-mist-400">Latest completed findings</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums text-mist-100">{latestCompleted?.summary?.findings ?? "—"}</dd>
            </div>
          </dl>
        </div>

        <div className="panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-ink-800 px-4 py-3">
            <span className="font-mono text-xs text-mist-400">cli · example command</span>
            <span className="chip">exit codes 0 / 2</span>
          </div>
          <div className="space-y-4 p-5 font-mono text-[12.5px] leading-6">
            <p className="text-mist-400">
              <span className="text-signal-soft">$</span> ghostcheck scan ./your-repo --fail-on warning --out report.json
            </p>
            <div className="rounded-lg border border-ink-800 bg-ink-950/80 p-4 text-mist-300">
              <p className="text-mist-100">GHOSTCHECK scan report — your-repo</p>
              <p className="mt-1.5 text-mist-400">7 stages · deterministic rules · local Git metadata</p>
              <p className="mt-3 text-mist-300">Each finding cites the instruction location, repository evidence, and confidence basis.</p>
              <p className="mt-2 text-mist-400">Review suggested corrections, then export a unified patch. Nothing is modified without approval.</p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-px border-t border-ink-800 bg-ink-800 text-center">
            {[
              { label: "Rules", value: RULES.length },
              { label: "Severities", value: SEVERITY_ORDER.length },
              { label: "Deterministic", value: "100%" },
            ].map((item) => (
              <div key={item.label} className="bg-ink-900 px-3 py-3">
                <p className="text-sm font-semibold text-mist-100">{item.value}</p>
                <p className="text-[11px] uppercase tracking-wider text-mist-400">{item.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="capabilities-heading">
        <div className="mb-5 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-signal-soft">What it checks</p>
            <h2 id="capabilities-heading" className="mt-1.5 text-2xl font-semibold tracking-tight text-mist-100">
              Evidence before accusations
            </h2>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {[
            {
              title: "Repository-grounded checks",
              body: "Paths, config files, package managers, frameworks, scripts, build tools, runtime versions and removed components are compared against the parsed repository snapshot.",
            },
            {
              title: "Documentation consistency",
              body: "Repeated directives, incompatible requirements, and manifest changes newer than the docs are surfaced with exact file and line evidence for human review.",
            },
            {
              title: "Reviewable corrections",
              body: "Every finding carries a confidence basis and a suggested correction. Accept a finding to include its safe rename edit in a downloadable unified patch.",
            },
          ].map((card) => (
            <article key={card.title} className="panel p-5">
              <h3 className="text-base font-semibold text-mist-100">{card.title}</h3>
              <p className="mt-2 text-sm leading-6 text-mist-300">{card.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="recent-heading" className="panel p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="recent-heading" className="text-lg font-semibold text-mist-100">
              Recent scans
            </h2>
            <p className="text-sm text-mist-400">Live records from this instance&apos;s SQLite database.</p>
          </div>
          <Link href="/history" className="btn-ghost">
            All scan history
          </Link>
        </div>
        <div className="mt-4">
          {recent.length === 0 ? (
            <EmptyState
              title="No scans yet"
              description="Start with a local repository directory or upload a ZIP archive. Results appear here as soon as the scan completes."
              action={
                <Link href="/onboarding" className="btn-primary">
                  Run the first scan
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Repository</th>
                    <th>Status</th>
                    <th>Findings</th>
                    <th>Created</th>
                    <th aria-label="Open" />
                  </tr>
                </thead>
                <tbody>
                  {recent.map((scan) => (
                    <tr key={scan.id}>
                      <td>
                        <Link href={`/repos/${scan.repoId}`} className="font-medium text-mist-100 hover:text-signal-soft">
                          {scan.repoName}
                        </Link>
                        <p className="font-mono text-[11px] text-mist-400">{scan.id}</p>
                      </td>
                      <td>
                        <StatusBadge status={scan.status} />
                      </td>
                      <td>{scan.summary ? scan.summary.findings : scan.status === "completed" ? "0" : "—"}</td>
                      <td className="whitespace-nowrap text-xs text-mist-400">{formatDateTime(scan.createdAt)}</td>
                      <td className="whitespace-nowrap text-right">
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
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-4">
        <StatCard label="Inputs" value="Local dir or ZIP" hint="Git history is inspected for local repositories; never for uploaded archives." />
        <StatCard label="Execution" value="Read-only" hint="Repository files are parsed as untrusted text. No repository scripts are executed." />
        <StatCard label="Corrections" value="Patch export" hint="Accepted rename corrections can be exported as a unified diff against stored snapshots." />
        <StatCard label="Semantic AI" value="Not enabled" hint="This build reports semantic/LLM analysis as not run. Every finding is deterministic." />
      </section>
    </div>
  );
}
