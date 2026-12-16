import { NextResponse } from "next/server";
import { getStore } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ scanId: string }> }): Promise<NextResponse> {
  const { scanId } = await context.params;
  const store = getStore();
  const scan = store.getScan(scanId);
  if (!scan) return NextResponse.json({ error: "Scan not found." }, { status: 404 });
  if (scan.status !== "completed") return NextResponse.json({ error: `Scan is ${scan.status}; no report is available.` }, { status: 409 });
  const report = store.getReport(scanId);
  if (!report) return NextResponse.json({ error: "Report data is unavailable." }, { status: 404 });
  const url = new URL(request.url);
  const body = JSON.stringify(report, null, 2) + "\n";
  const headers: Record<string, string> = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  if (url.searchParams.get("download") === "1") {
    headers["Content-Disposition"] = `attachment; filename="ghostcheck-${scanId}.json"`;
  }
  return new NextResponse(body, { status: 200, headers });
}
