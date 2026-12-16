import { NextResponse } from "next/server";
import { getStore, InputError, startLocalScan } from "@/lib/server";
import { jsonError } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, context: { params: Promise<{ repoId: string }> }): Promise<NextResponse> {
  try {
    const { repoId } = await context.params;
    const store = getStore();
    const repo = store.getRepo(repoId);
    if (!repo) throw new InputError("Repository record not found.");
    if (repo.sourceType !== "local" || !repo.sourceUri) {
      throw new InputError("This repository came from an uploaded archive. Upload the archive again to run a new scan.");
    }
    const result = await startLocalScan({ path: repo.sourceUri, repoId });
    return NextResponse.json(result, { status: 202 });
  } catch (error) {
    return jsonError(error);
  }
}
