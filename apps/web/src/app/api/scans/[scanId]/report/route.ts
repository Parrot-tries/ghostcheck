import { NextResponse } from "next/server";
import { toSarif } from "@ghostcheck/analyzer";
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
  const format = url.searchParams.get("format") ?? "json";
  if (format !== "json" && format !== "sarif") {
    return NextResponse.json({ error: `Unsupported report format '${format}'. Expected 'json' or 'sarif'.` }, { status: 400 });
  }
  const body = JSON.stringify(format === "sarif" ? toSarif(report) : report, null, 2) + "\n";
  const headers: Record<string, string> = {
    "Content-Type": format === "sarif" ? "application/sarif+json; charset=utf-8" : "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
  if (url.searchParams.get("download") === "1") {
    headers["Content-Disposition"] = `attachment; filename="ghostcheck-${scanId}.${format === "sarif" ? "sarif" : "json"}"`;
  }
  return new NextResponse(body, { status: 200, headers });
}
