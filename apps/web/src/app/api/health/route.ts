import { NextResponse } from "next/server";
import { getStore, dataPaths } from "@/lib/server";
import { TOOL_VERSION } from "@ghostcheck/analyzer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const store = getStore();
  const scans = store.listScans({ limit: 1 });
  const paths = dataPaths();
  return NextResponse.json({
    status: "ok",
    product: "ghostcheck",
    version: TOOL_VERSION,
    time: new Date().toISOString(),
    database: { path: paths.db, reachable: true },
    latestScanId: scans[0]?.id ?? null,
  });
}
