import { NextResponse } from "next/server";
import { compareReports } from "@ghostcheck/analyzer";
import { getStore } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const baseId = url.searchParams.get("base");
  const targetId = url.searchParams.get("target");
  if (!baseId || !targetId) return NextResponse.json({ error: "Query parameters 'base' and 'target' are required." }, { status: 400 });
  if (baseId === targetId) return NextResponse.json({ error: "Choose two different scans to compare." }, { status: 400 });
  const store = getStore();
  const base = store.getReport(baseId);
  const target = store.getReport(targetId);
  if (!base) return NextResponse.json({ error: `Base scan '${baseId}' has no completed report.` }, { status: 404 });
  if (!target) return NextResponse.json({ error: `Target scan '${targetId}' has no completed report.` }, { status: 404 });
  return NextResponse.json({ comparison: compareReports(base, target) });
}
