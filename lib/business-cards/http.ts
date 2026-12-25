import { NextRequest, NextResponse } from "next/server";
import { HttpError } from "@/lib/adams-harness/server-store";
import { ApiAuthError } from "@/lib/auth/server-auth";
import { slugSchema } from "./card-rules";

/** Runs a handler and maps failures to short JSON errors that reveal nothing internal. */
export async function respond(label: string, handler: () => Promise<Response | object>): Promise<Response> {
  try {
    const result = await handler();
    return result instanceof Response ? result : NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof HttpError || error instanceof ApiAuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error(label, { errorType: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: "Request failed" }, { status: 500 });
  }
}

export async function slugParam(params: Promise<{ slug: string }>): Promise<string> {
  const slug = slugSchema.safeParse((await params).slug);
  if (!slug.success) throw new HttpError(404, "Card not found");
  return slug.data;
}

export function clientIp(request: NextRequest): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
}
