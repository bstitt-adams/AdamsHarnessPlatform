import { NextRequest, NextResponse } from "next/server";
import { getSiteJobs } from "@/lib/site/data";

/** GET /api/site/jobs?type=full-time|internship|apprenticeship — public, published-only. */
export async function GET(request: NextRequest) {
  const type = request.nextUrl.searchParams.get("type") ?? undefined;
  const jobs = await getSiteJobs(type);
  return NextResponse.json({ jobs });
}
