import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getStore } from "@/lib/server";
import { EmptyState, PageHeader } from "@/components/ui";
import { ScanTabs } from "@/components/ScanTabs";
import { GraphExplorer } from "@/components/GraphExplorer";

export const dynamic = "force-dynamic";

export default async function GraphPage({ params }: { params: Promise<{ scanId: string }> }): Promise<ReactNode> {
  const { scanId } = await params;
  const store = getStore();
  const scan = store.getScan(scanId);
  if (!scan) notFound();
  const report = store.getReport(scanId);
  if (!report) {
    return (
      <div>
        <PageHeader eyebrow="Repository graph" title={scan.repoName} description="A completed scan report is required to inspect the repository graph." />
        <ScanTabs scanId={scan.id} active="overview" completed={false} findingsCount={0} />
        <EmptyState title="No completed report" description={scan.error ?? "Wait for the scan to complete or start a new scan."} action={<Link href={`/scans/${scan.id}`} className="btn-primary">Back to scan</Link>} />
      </div>
    );
  }
  return (
    <div>
      <PageHeader
        eyebrow="Repository graph"
        title={scan.repoName}
        description="Relationships among instruction files, directories, manifests, configs, tooling, dependencies, commands, and documented paths. Missing documented paths are flagged from the deterministic findings."
      />
      <ScanTabs scanId={scan.id} active="graph" completed={true} findingsCount={report.findings.length} />
      <GraphExplorer graph={report.graph} />
    </div>
  );
}
