import { NextResponse } from "next/server";
import { getStore, requestScanCancel } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, context: { params: Promise<{ scanId: string }> }): Promise<NextResponse> {
  const { scanId } = await context.params;
  const store = getStore();
  const scan = store.getScan(scanId);
  if (!scan) return NextResponse.json({ error: "Scan not found." }, { status: 404 });
  if (scan.status !== "queued" && scan.status !== "running") {
    return NextResponse.json({ error: `Scan is already ${scan.status}.` }, { status: 409 });
  }
  const cancelled = requestScanCancel(scanId);
  const updated = store.getScan(scanId);
  return NextResponse.json({ cancelRequested: cancelled, scan: updated }, { status: 202 });
}
