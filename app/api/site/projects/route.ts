import { NextRequest, NextResponse } from "next/server";
import { getSiteProject, getSiteProjects } from "@/lib/site/data";
import type { SiteMarket } from "@/lib/schema";

/**
 * GET /api/site/projects — public, published-only.
 *   ?slug=lexington-medical-center → single project
 *   ?market=healthcare             → filtered list
 */
export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("slug");
  const market = request.nextUrl.searchParams.get("market") as SiteMarket | null;
  if (slug) {
    const project = await getSiteProject(slug);
    return project ? NextResponse.json({ project }) : NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const projects = await getSiteProjects(market ?? undefined);
  return NextResponse.json({ projects });
}
