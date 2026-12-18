import { NextResponse } from "next/server";
import { z } from "zod";
import { formatZodError } from "@ghostcheck/shared";
import { readJsonBody, jsonError } from "@/lib/api";
import { getStore } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const pruneSchema = z
  .object({
    keepPerRepo: z.number().int().min(0).max(10_000),
    dryRun: z.boolean().optional(),
  })
  .strict();

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const parsed = pruneSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return NextResponse.json({ error: `Invalid retention request: ${formatZodError(parsed.error)}` }, { status: 400 });
    }
    const { keepPerRepo, dryRun } = parsed.data;
    const store = getStore();
    const selected = store.pruneScans({ keep: keepPerRepo, dryRun: dryRun === true });
    return NextResponse.json({
      keepPerRepo,
      dryRun: dryRun === true,
      deletedCount: dryRun === true ? 0 : selected.length,
      matchedCount: selected.length,
      scans: selected.map((scan) => ({
        id: scan.id,
        repoId: scan.repoId,
        repoName: scan.repoName,
        status: scan.status,
        sourceType: scan.sourceType,
        createdAt: scan.createdAt,
        completedAt: scan.completedAt,
      })),
    });
  } catch (error) {
    return jsonError(error);
  }
}
