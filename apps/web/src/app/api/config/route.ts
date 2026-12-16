import { NextResponse } from "next/server";
import { RULES } from "@ghostcheck/shared";
import { CONFIG_LIMITS } from "@ghostcheck/core";
import { getStoredConfig, resetStoredConfig, saveStoredConfig } from "@/lib/server";
import { jsonError } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({ config: getStoredConfig(), limits: CONFIG_LIMITS, rules: RULES });
}

export async function PUT(request: Request): Promise<NextResponse> {
  try {
    const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.includes("application/json")) return NextResponse.json({ error: "Expected an application/json request body." }, { status: 415 });
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Request body is not valid JSON." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Expected a JSON object with configuration fields." }, { status: 400 });
    }
    const config = saveStoredConfig(body);
    return NextResponse.json({ config, limits: CONFIG_LIMITS, rules: RULES });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(): Promise<NextResponse> {
  const config = resetStoredConfig();
  return NextResponse.json({ config, limits: CONFIG_LIMITS, rules: RULES });
}
