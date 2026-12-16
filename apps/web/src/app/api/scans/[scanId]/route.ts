import { NextResponse } from "next/server";
import { getStore } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ scanId: string }> }): Promise<NextResponse> {
  const { scanId } = await context.params;
  const store = getStore();
  const scan = store.getScan(scanId);
  if (!scan) return NextResponse.json({ error: "Scan not found." }, { status: 404 });
  return NextResponse.json({ scan });
}
