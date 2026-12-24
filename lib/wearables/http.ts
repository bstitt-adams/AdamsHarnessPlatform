import { NextRequest, NextResponse } from "next/server";
import type { z } from "zod";
import { HttpError } from "@/lib/adams-harness/server-store";
import { ApiAuthError } from "@/lib/auth/server-auth";
import { DevinError } from "@/lib/devin/client";
import { HermesError } from "@/lib/hermes/client";
import { clampInt, MAX_COLS, MAX_ROWS } from "./format";

/**
 * Origins allowed to call the wearables API from a browser context (the Even
 * Hub WebView). Native clients such as the Blade send no Origin and need none.
 */
function corsHeaders(request: NextRequest): Record<string, string> {
  const origin = request.headers.get("origin");
  const allowed = (process.env.WEARABLES_CORS_ORIGINS || "").split(",").map((o) => o.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

export function preflight(request: NextRequest): NextResponse {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request) });
}

/** Runs a wearables handler and maps every failure to a short, safe JSON error. */
export async function respond(request: NextRequest, handler: () => Promise<unknown>): Promise<NextResponse> {
  const headers = { ...corsHeaders(request), "Cache-Control": "no-store" };
  const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers });
  try {
    return NextResponse.json(await handler(), { headers });
  } catch (error) {
    if (error instanceof HttpError || error instanceof ApiAuthError) return fail(error.status, error.message);
    if (error instanceof DevinError || error instanceof HermesError) {
      const agent = error instanceof DevinError ? "Devin" : "Hermes";
      if (error.kind === "not_configured") return fail(503, `${agent} is not configured`);
      const status = error instanceof DevinError ? error.status : undefined;
      if (status === 404) return fail(404, "Session not found");
      console.error("Wearables upstream error", { agent, kind: error.kind, status });
      return fail(502, `${agent} is unavailable`);
    }
    console.error("Wearables route error", { errorType: error instanceof Error ? error.name : "unknown" });
    return fail(500, "Request failed");
  }
}

/** Parses a JSON body against a schema; anything else is a 400. */
export async function readJson<T>(request: NextRequest, schema: z.ZodType<T>): Promise<T> {
  const raw = await request.text();
  if (raw.length > 16_000) throw new HttpError(413, "Request too large");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new HttpError(400, "Invalid request");
  return parsed.data;
}

/** Display geometry from the query string, bounded so a client cannot ask for huge pages. */
export function viewport(request: NextRequest): { cols: number; rows: number; page?: number } {
  const q = request.nextUrl.searchParams;
  return {
    cols: clampInt(q.get("cols") ?? undefined, 16, MAX_COLS, 30),
    rows: clampInt(q.get("rows") ?? undefined, 3, MAX_ROWS, 9),
    ...(q.has("page") ? { page: clampInt(q.get("page"), 1, 10_000, 1) } : {}),
  };
}
