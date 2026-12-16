import { NextResponse } from "next/server";
import { ConfigError } from "@ghostcheck/core";
import { InputError } from "./server";

export function jsonError(error: unknown, fallbackStatus = 500): NextResponse {
  if (error instanceof InputError || error instanceof ConfigError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  const message = error instanceof Error ? error.message : "Unexpected server error";
  const status = fallbackStatus;
  console.error(`[ghostcheck] API error: ${message}`);
  return NextResponse.json({ error: status === 500 ? message : message }, { status });
}

export async function readJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new InputError("Expected an application/json request body.");
  }
  const raw = await request.text();
  if (raw.length > 1024 * 1024) throw new InputError("Request body is too large.");
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new InputError("Request body is not valid JSON.");
  }
}
