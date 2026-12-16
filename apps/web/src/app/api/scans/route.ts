import { NextResponse } from "next/server";
import { getStore, InputError, startLocalScan, startZipScan } from "@/lib/server";
import { jsonError } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const repoId = url.searchParams.get("repoId") ?? undefined;
  const store = getStore();
  return NextResponse.json({ scans: store.listScans({ repoId, limit: 100 }) });
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("multipart/form-data")) {
      const contentLength = Number(request.headers.get("content-length") ?? "0");
      if (contentLength > 105 * 1024 * 1024) throw new InputError("Uploaded archive is too large.");
      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        throw new InputError("Unable to parse multipart upload.");
      }
      const file = form.get("file");
      if (!(file instanceof File)) throw new InputError("Attach a ZIP archive in the 'file' form field.");
      const result = await startZipScan(file);
      return NextResponse.json(result, { status: 202 });
    }
    if (contentType.includes("application/json")) {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        throw new InputError("Request body is not valid JSON.");
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new InputError("Expected a JSON object with a 'path' field.");
      const record = body as Record<string, unknown>;
      if (typeof record.path !== "string") throw new InputError("Field 'path' must be a string.");
      if (record.repoId !== undefined && typeof record.repoId !== "string") throw new InputError("Field 'repoId' must be a string.");
      const result = await startLocalScan({ path: record.path, repoId: record.repoId as string | undefined });
      return NextResponse.json(result, { status: 202 });
    }
    throw new InputError("Use application/json for a local directory scan or multipart/form-data with a 'file' field for a ZIP upload.");
  } catch (error) {
    return jsonError(error);
  }
}
