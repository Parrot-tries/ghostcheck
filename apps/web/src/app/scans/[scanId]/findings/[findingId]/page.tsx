import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getRule } from "@ghostcheck/shared";
import { getStore } from "@/lib/server";
import { PageHeader, SeverityBadge, VerificationBadge, formatDateTime } from "@/components/ui";
import { ScanTabs } from "@/components/ScanTabs";
import { ReviewPanel } from "@/components/ReviewPanel";

export const dynamic = "force-dynamic";

export default async function FindingDetailPage({
  params,
}: {
  params: Promise<{ scanId: string; findingId: string }>;
}): Promise<ReactNode> {
  const { scanId, findingId } = await params;
  const store = getStore();
  const scan = store.getScan(scanId);
  if (!scan) notFound();
  const report = store.getReport(scanId);
  const finding = report?.findings.find((item) => item.id === findingId) ?? null;
  if (!report || !finding) notFound();
  const rule = getRule(finding.ruleId);
  const actions = store.listReviewActions(scanId).filter((item) => item.findingId === findingId);
  const lastNote = [...actions].reverse().find((item) => item.note)?.note ?? "";
  const correction = finding.suggestedCorrection;
  const automaticPatchAvailable = correction.available && correction.operation !== "manual" && Boolean(correction.replacementText !== undefined || correction.operation === "delete-line");

  return (
    <div>
      <PageHeader
        eyebrow="Finding detail"
        title={finding.title}
        description={`${finding.ruleId} · ${finding.id} · ${finding.filePath}:${finding.lineStart}${finding.lineEnd !== finding.lineStart ? `–${finding.lineEnd}` : ""}`}
        actions={
          <Link href={`/scans/${scan.id}/findings`} className="btn-ghost">
            Back to findings
          </Link>
        }
      />
      <ScanTabs scanId={scan.id} active="findings" completed={true} findingsCount={report.findings.length} />

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <SeverityBadge severity={finding.severity} />
        <VerificationBadge status={finding.verificationStatus} />
        <span className="chip">family: {finding.family}</span>
        <span className="chip">confidence: {finding.confidence.level}</span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_0.9fr]">
        <div className="space-y-6">
          <section className="panel p-5">
            <h2 className="text-base font-semibold text-mist-100">Documented instruction</h2>
            <p className="mt-1 text-xs text-mist-400">
              {finding.filePath}, line {finding.lineStart}
              {finding.lineEnd !== finding.lineStart ? `–${finding.lineEnd}` : ""}
            </p>
            <pre className="code-block mt-3 whitespace-pre-wrap break-words">{finding.originalText}</pre>
          </section>

          <section className="panel p-5">
            <h2 className="text-base font-semibold text-mist-100">Why this finding was generated</h2>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-mist-200">{finding.explanation}</p>
            <div className="mt-4 rounded-lg border border-ink-700/60 bg-ink-950/50 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-mist-400">Confidence basis ({finding.confidence.level})</h3>
              <p className="mt-1.5 text-sm leading-6 text-mist-300">{finding.confidence.basis}</p>
              <p className="mt-2 text-xs text-mist-400">Confidence is a reviewer aid, not a calibrated probability.</p>
            </div>
          </section>

          <section className="panel p-5">
            <h2 className="text-base font-semibold text-mist-100">Evidence ({finding.evidence.length})</h2>
            <ul className="mt-4 space-y-3">
              {finding.evidence.map((item, index) => (
                <li key={index} className="panel-subtle p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="chip">{item.kind}</span>
                    {item.filePath ? (
                      <span className="break-all font-mono text-xs text-mist-200">
                        {item.filePath}
                        {item.lineStart ? `:${item.lineStart}` : ""}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-2 text-sm leading-6 text-mist-200">{item.summary}</p>
                  {item.detail ? <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-5 text-mist-400">{item.detail}</p> : null}
                </li>
              ))}
            </ul>
          </section>

          <section className="panel p-5">
            <h2 className="text-base font-semibold text-mist-100">Suggested correction</h2>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="chip">operation: {correction.operation}</span>
              <span className="chip">{correction.available ? "automatic patch available" : "manual correction only"}</span>
            </div>
            <p className="mt-3 text-sm leading-6 text-mist-200">{correction.summary}</p>
            {correction.replacementText !== undefined ? (
              <div className="mt-4 grid gap-3">
                <div>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-red-300">Current line(s)</p>
                  <pre className="code-block whitespace-pre-wrap break-words border-red-500/25 bg-red-500/5">{finding.originalText}</pre>
                </div>
                <div>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">Proposed replacement</p>
                  <pre className="code-block whitespace-pre-wrap break-words border-emerald-500/25 bg-emerald-500/5">{correction.replacementText || "(line removed)"}</pre>
                </div>
              </div>
            ) : null}
            {correction.targetLineStart !== undefined ? (
              <p className="mt-3 text-xs text-mist-400">
                Target lines: {correction.targetLineStart}
                {correction.targetLineEnd !== undefined && correction.targetLineEnd !== correction.targetLineStart ? `–${correction.targetLineEnd}` : ""}
              </p>
            ) : null}
          </section>
        </div>

        <div className="space-y-6">
          <ReviewPanel
            scanId={scan.id}
            findingId={finding.id}
            initialStatus={finding.verificationStatus}
            initialNote={lastNote}
            automaticPatchAvailable={automaticPatchAvailable}
          />

          <section className="panel p-5">
            <h2 className="text-base font-semibold text-mist-100">Rule reference</h2>
            {rule ? (
              <>
                <p className="mt-2 font-mono text-xs text-signal-soft">{rule.id}</p>
                <p className="mt-2 text-sm leading-6 text-mist-300">{rule.description}</p>
                <p className="mt-2 text-xs text-mist-400">Default severity: {rule.defaultSeverity}</p>
              </>
            ) : (
              <p className="mt-2 text-sm text-mist-300">No rule metadata is registered for this rule id.</p>
            )}
          </section>

          <section className="panel p-5">
            <h2 className="text-base font-semibold text-mist-100">Review audit trail</h2>
            {actions.length === 0 ? (
              <p className="mt-2 text-sm text-mist-400">No review actions have been recorded for this finding.</p>
            ) : (
              <ol className="mt-3 space-y-3">
                {[...actions].reverse().map((action) => (
                  <li key={action.id} className="border-l-2 border-ink-700 pl-3">
                    <p className="text-sm font-medium text-mist-200">
                      {action.action} <span className="font-normal text-mist-400">· #{action.id}</span>
                    </p>
                    <p className="text-xs text-mist-400">{formatDateTime(action.createdAt)}</p>
                    {action.note ? <p className="mt-1 whitespace-pre-wrap text-sm text-mist-300">{action.note}</p> : null}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
