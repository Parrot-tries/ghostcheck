import { NextResponse } from "next/server";
import { getStore } from "@/lib/server";
import { jsonError } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIONS = new Set(["accepted", "rejected", "reset"]);

export async function POST(request: Request, context: { params: Promise<{ scanId: string; findingId: string }> }): Promise<NextResponse> {
  try {
    const { scanId, findingId } = await context.params;
    const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.includes("application/json")) {
      return NextResponse.json({ error: "Expected an application/json request body." }, { status: 415 });
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Request body is not valid JSON." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Expected a JSON object with 'action' and optional 'note'." }, { status: 400 });
    }
    const record = body as Record<string, unknown>;
    if (typeof record.action !== "string" || !ACTIONS.has(record.action)) {
      return NextResponse.json({ error: "Field 'action' must be accepted, rejected, or reset." }, { status: 400 });
    }
    if (record.note !== undefined && record.note !== null && typeof record.note !== "string") {
      return NextResponse.json({ error: "Field 'note' must be a string." }, { status: 400 });
    }
    const note = typeof record.note === "string" ? record.note : undefined;
    if (note && note.length > 2000) return NextResponse.json({ error: "Review note is too long." }, { status: 400 });
    const store = getStore();
    const scan = store.getScan(scanId);
    if (!scan) return NextResponse.json({ error: "Scan not found." }, { status: 404 });
    if (scan.status !== "completed") return NextResponse.json({ error: "Only completed scans can be reviewed." }, { status: 409 });
    const result = store.reviewFinding(scanId, findingId, record.action as "accepted" | "rejected" | "reset", note);
    if (!result) return NextResponse.json({ error: "Finding not found in this scan." }, { status: 404 });
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
