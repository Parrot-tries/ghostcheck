import { NextResponse } from "next/server";
import { buildUnifiedPatch } from "@ghostcheck/core";
import { getStore } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ scanId: string }> }): Promise<NextResponse> {
  const { scanId } = await context.params;
  const store = getStore();
  const scan = store.getScan(scanId);
  if (!scan) return NextResponse.json({ error: "Scan not found." }, { status: 404 });
  const report = store.getReport(scanId);
  if (!report) return NextResponse.json({ error: "No completed report is available for this scan." }, { status: 409 });
  const accepted = report.findings.filter((finding) => finding.verificationStatus === "accepted");
  const snapshots = store.listInstructionSnapshots(scanId);
  const result = buildUnifiedPatch(
    Object.entries(snapshots).map(([path, content]) => ({ path, content })),
    accepted,
  );
  const url = new URL(request.url);
  if (url.searchParams.get("format") === "json") {
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  }
  const patchBody = result.patch || "# No automatic corrections were applied by accepted findings.\n";
  return new NextResponse(patchBody, {
    status: 200,
    headers: {
      "Content-Type": "text/x-diff; charset=utf-8",
      "Content-Disposition": `attachment; filename="ghostcheck-${scanId}.patch"`,
      "Cache-Control": "no-store",
      "X-Patch-Files": String(result.filesChanged),
      "X-Patch-Corrections": String(result.correctionsApplied),
      "X-Patch-Skipped": String(result.skipped.length),
    },
  });
}
