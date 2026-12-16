import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { InstructionCategory } from "@ghostcheck/shared";
import { getStore } from "@/lib/server";
import { EmptyState, PageHeader, getParam } from "@/components/ui";
import { ScanTabs } from "@/components/ScanTabs";

export const dynamic = "force-dynamic";

const CATEGORIES: Array<InstructionCategory | ""> = [
  "",
  "command",
  "build",
  "test",
  "path",
  "framework",
  "package_manager",
  "dependency",
  "architecture",
  "environment",
  "convention",
  "unclassified",
];

const MAX_RENDERED_LINES = 1500;
const MAX_RENDERED_INSTRUCTIONS = 250;

export default async function InstructionsPage({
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
        <PageHeader eyebrow="Instruction explorer" title={scan.repoName} description="A completed scan report is required to explore extracted instructions." />
        <ScanTabs scanId={scan.id} active="overview" completed={false} findingsCount={0} />
        <EmptyState title="No completed report" description={scan.error ?? "Wait for the scan to complete or start a new scan."} action={<Link href={`/scans/${scan.id}`} className="btn-primary">Back to scan</Link>} />
      </div>
    );
  }

  const snapshots = store.listInstructionSnapshots(scanId);
  const files = report.instructionFiles;
  const requestedFile = getParam(query.file);
  const selectedFile = files.find((item) => item.path === requestedFile)?.path ?? files[0]?.path ?? "";
  const selectedContent = selectedFile ? snapshots[selectedFile] ?? null : null;
  const lines = selectedContent === null ? [] : selectedContent.replace(/\r\n/g, "\n").split("\n");
  const displayedLines = lines.slice(0, MAX_RENDERED_LINES);

  const category = getParam(query.category);
  const q = getParam(query.q).trim();
  const needle = q.toLowerCase();
  const fileCounts = new Map<string, number>();
  for (const instruction of report.instructions) fileCounts.set(instruction.filePath, (fileCounts.get(instruction.filePath) ?? 0) + 1);

  const filtered = report.instructions.filter((instruction) => {
    if (category && instruction.category !== category) return false;
    if (selectedFile && selectedFile !== "__all__" && instruction.filePath !== selectedFile) return false;
    if (needle) {
      const haystack = `${instruction.value} ${instruction.originalText} ${instruction.filePath} ${instruction.category} ${instruction.key ?? ""}`.toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });
  const shown = filtered.slice(0, MAX_RENDERED_INSTRUCTIONS);

  const fileHref = (path: string): string => {
    const next = new URLSearchParams();
    next.set("file", path);
    if (category) next.set("category", category);
    if (q) next.set("q", q);
    return `?${next.toString()}`;
  };

  return (
    <div>
      <PageHeader
        eyebrow="Instruction explorer"
        title={scan.repoName}
        description={`${report.instructions.length} extracted instructions across ${files.length} instruction files. Source text is shown exactly as stored in the scan snapshot.`}
        actions={
          <a href={`/api/scans/${scan.id}/report?download=1`} className="btn-ghost">
            JSON report
          </a>
        }
      />
      <ScanTabs scanId={scan.id} active="instructions" completed={true} findingsCount={report.findings.length} />

      {files.length === 0 ? (
        <EmptyState title="No instruction files found" description="The scanner did not detect AGENTS.md, CLAUDE.md, .cursorrules, README files, contributor docs, or project documentation at the repository root or conventional documentation locations." />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
          <aside className="panel h-fit p-3" aria-label="Instruction files">
            <h2 className="px-2 pb-2 pt-1 text-xs font-semibold uppercase tracking-wider text-mist-400">Instruction files</h2>
            <ul className="space-y-1">
              {files.map((file) => {
                const active = file.path === selectedFile;
                return (
                  <li key={file.path}>
                    <Link
                      href={fileHref(file.path)}
                      aria-current={active ? "true" : undefined}
                      className={`block rounded-lg px-2.5 py-2 transition-colors ${active ? "bg-ink-800 text-mist-100" : "text-mist-300 hover:bg-ink-850"}`}
                    >
                      <span className="block break-all font-mono text-xs">{file.path}</span>
                      <span className="mt-1 block text-[11px] text-mist-400">
                        {file.kind.replace("_", " ")} · {lines.length > 0 && active ? `${file.lines} lines` : `${file.lines} lines`} · {fileCounts.get(file.path) ?? 0} extracted
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </aside>

          <div className="min-w-0 space-y-6">
            <section className="panel overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-800 px-4 py-3">
                <div className="min-w-0">
                  <h2 className="truncate font-mono text-sm text-mist-100">{selectedFile || "No file selected"}</h2>
                  <p className="text-xs text-mist-400">Original snapshot · {lines.length} line(s)</p>
                </div>
                {selectedFile ? (
                  <Link href={fileHref("__all__")} className="btn-ghost !py-1.5 text-xs">
                    Filter instructions from all files
                  </Link>
                ) : null}
              </div>
              {selectedContent === null ? (
                <p className="p-4 text-sm text-mist-400">No stored snapshot is available for this file.</p>
              ) : (
                <>
                  <div className="max-h-[520px] overflow-auto bg-ink-950/70">
                    <table className="w-full border-collapse font-mono text-xs leading-6">
                      <tbody>
                        {displayedLines.map((line, index) => (
                          <tr key={index} id={`L${index + 1}`} className="align-top hover:bg-ink-850/60">
                            <td className="w-12 select-none border-r border-ink-800 px-2 text-right text-mist-400/70">{index + 1}</td>
                            <td className="whitespace-pre-wrap break-words px-3 text-mist-200">{line || " "}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {lines.length > MAX_RENDERED_LINES ? (
                    <p className="border-t border-ink-800 px-4 py-2 text-xs text-amber-200">
                      Display limited to the first {MAX_RENDERED_LINES} of {lines.length} lines. Download the JSON report for the complete stored snapshot if needed.
                    </p>
                  ) : null}
                </>
              )}
            </section>

            <section className="panel p-4 sm:p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-mist-100">Extracted instructions</h2>
                  <p className="text-xs text-mist-400">
                    {filtered.length} match{filtered.length === 1 ? "" : "es"}
                    {selectedFile && selectedFile !== "__all__" ? ` in ${selectedFile}` : " across all files"}
                    {filtered.length > MAX_RENDERED_INSTRUCTIONS ? ` · showing first ${MAX_RENDERED_INSTRUCTIONS}` : ""}
                  </p>
                </div>
              </div>
              <form method="GET" action={`/scans/${scan.id}/instructions`} className="mt-4 grid gap-3 sm:grid-cols-[1fr_190px_auto] sm:items-end">
                <input type="hidden" name="file" value={selectedFile} />
                <div>
                  <label htmlFor="q" className="label">
                    Search instruction text
                  </label>
                  <input id="q" name="q" type="search" defaultValue={q} className="input" placeholder="e.g. npm, src/, python" />
                </div>
                <div>
                  <label htmlFor="category" className="label">
                    Category
                  </label>
                  <select id="category" name="category" defaultValue={category} className="input">
                    {CATEGORIES.map((item) => (
                      <option key={item} value={item}>
                        {item || "All categories"}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2">
                  <button type="submit" className="btn-primary">
                    Filter
                  </button>
                  {selectedFile ? (
                    <Link href={`?file=${encodeURIComponent(selectedFile)}`} className="btn-ghost">
                      Clear
                    </Link>
                  ) : null}
                </div>
              </form>

              {shown.length === 0 ? (
                <div className="mt-5">
                  <EmptyState title="No instructions match" description="Change the search text or category, or select another instruction file." />
                </div>
              ) : (
                <ul className="mt-5 space-y-3">
                  {shown.map((instruction) => (
                    <li key={instruction.id} className="panel-subtle p-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="chip">{instruction.category}</span>
                        <span className="font-mono text-xs text-mist-300">
                          {instruction.filePath}:{instruction.lineStart}
                          {instruction.lineEnd !== instruction.lineStart ? `–${instruction.lineEnd}` : ""}
                        </span>
                        <span className="text-[11px] text-mist-400">confidence {Math.round(instruction.extractionConfidence * 100)}% · extraction heuristic</span>
                      </div>
                      <p className="mt-2 break-words text-sm text-mist-100">{instruction.originalText}</p>
                      <p className="mt-1.5 break-words font-mono text-xs text-mist-300">
                        value: {instruction.value}
                        {instruction.key ? ` · key: ${instruction.key}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
