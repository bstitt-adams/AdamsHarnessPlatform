import { NextRequest, NextResponse } from "next/server";
import { getSitePages, getSiteProjects, getSiteJobs, getSiteAnnouncements } from "@/lib/site/data";

interface Hit {
  kind: "page" | "project" | "job" | "announcement";
  title: string;
  summary?: string;
  href: string;
}

const matches = (q: string, ...fields: (string | undefined)[]) =>
  fields.some((f) => (f ?? "").toLowerCase().includes(q));

/** GET /api/site/search?q= — token-AND search over published site content. */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase();
  if (!q) return NextResponse.json({ hits: [] });
  const tokens = q.split(/\s+/);

  const [pages, projects, jobs, announcements] = await Promise.all([
    getSitePages(),
    getSiteProjects(),
    getSiteJobs(),
    getSiteAnnouncements(50),
  ]);

  const all = (...f: (string | undefined)[]) => tokens.every((t) => matches(t, ...f));
  const hits: Hit[] = [
    ...pages.filter((p) => all(p.title, p.summary, p.bodyMd)).map((p) => ({ kind: "page" as const, title: p.title, summary: p.summary, href: p.path })),
    ...projects.filter((p) => all(p.title, p.summary, p.bodyMd, p.location, p.market)).map((p) => ({ kind: "project" as const, title: p.title, summary: p.summary, href: `/project-portfolio/${p.slug}` })),
    ...jobs.filter((j) => all(j.title, j.bodyMd, j.location, j.department)).map((j) => ({ kind: "job" as const, title: j.title, summary: j.location, href: `/careers/${j.slug}` })),
    ...announcements.filter((a) => all(a.title, a.summary, a.bodyMd)).map((a) => ({ kind: "announcement" as const, title: a.title, summary: a.summary, href: `/our-company/announcements/${a.slug}` })),
  ];
  return NextResponse.json({ hits: hits.slice(0, 50) });
}
