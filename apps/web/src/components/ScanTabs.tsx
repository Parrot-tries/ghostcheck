import Link from "next/link";
import type { ReactNode } from "react";

export function ScanTabs({
  scanId,
  active,
  completed,
  findingsCount,
}: {
  scanId: string;
  active: "overview" | "findings" | "instructions" | "graph";
  completed: boolean;
  findingsCount: number;
}): ReactNode {
  const tabs: Array<{ key: string; href: string; label: string; enabled: boolean }> = [
    { key: "overview", href: `/scans/${scanId}`, label: "Scan overview", enabled: true },
    { key: "findings", href: `/scans/${scanId}/findings`, label: `Findings${completed ? ` (${findingsCount})` : ""}`, enabled: completed },
    { key: "instructions", href: `/scans/${scanId}/instructions`, label: "Instruction explorer", enabled: completed },
    { key: "graph", href: `/scans/${scanId}/graph`, label: "Repository graph", enabled: completed },
  ];
  return (
    <div className="mb-6 flex flex-wrap gap-1 rounded-xl border border-ink-800 bg-ink-900/70 p-1">
      {tabs.map((tab) =>
        tab.enabled ? (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={active === tab.key ? "page" : undefined}
            className={`rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
              active === tab.key ? "bg-ink-800 text-mist-100" : "text-mist-400 hover:bg-ink-850 hover:text-mist-100"
            }`}
          >
            {tab.label}
          </Link>
        ) : (
          <span key={tab.key} className="cursor-not-allowed rounded-lg px-3.5 py-2 text-sm text-mist-400/50" aria-disabled="true">
            {tab.label}
          </span>
        ),
      )}
    </div>
  );
}
