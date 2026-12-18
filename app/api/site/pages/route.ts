import { NextRequest, NextResponse } from "next/server";
import { getSitePage, getSitePages } from "@/lib/site/data";

/**
 * GET /api/site/pages — public, published-only.
 *   ?path=/services/pre-construction → single page
 *   ?pageType=service                → list by type
 */
export async function GET(request: NextRequest) {
  const path = request.nextUrl.searchParams.get("path");
  const pageType = request.nextUrl.searchParams.get("pageType");
  if (path) {
    const page = await getSitePage(path);
    return page ? NextResponse.json({ page }) : NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const pages = await getSitePages(pageType ?? undefined);
  return NextResponse.json({ pages });
}
