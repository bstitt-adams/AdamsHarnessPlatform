import { NextRequest, NextResponse } from "next/server";
import { getSiteAnnouncements } from "@/lib/site/data";

/** GET /api/site/announcements?limit=20 — public, published-only. */
export async function GET(request: NextRequest) {
  const limit = Number(request.nextUrl.searchParams.get("limit") ?? 20);
  const announcements = await getSiteAnnouncements(Math.min(limit, 100));
  return NextResponse.json({ announcements });
}
