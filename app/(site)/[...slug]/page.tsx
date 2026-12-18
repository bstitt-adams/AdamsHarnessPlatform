import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS, type SiteMarket, type SitePageDoc, type SiteJobDoc, type SiteAnnouncementDoc } from "@/lib/schema";
import {
  getSitePage,
  getSiteProject,
  getSiteProjects,
  loadSiteCtx,
  siteDataNeeds,
} from "@/lib/site/data";
import { PAGE_TEMPLATES, ProjectDetail, JobDetail, AnnouncementDetail, ProjectCard } from "@/components/site/page-templates";

const MARKETS: SiteMarket[] = ["industrial", "healthcare", "commercial", "institutional", "government", "pharmaceutical", "mission-critical"];

/**
 * Catch-all resolver for the corporate site. Static/explicit routes always
 * win (the marketing funnel keeps its own paths); this handles leaf content:
 *   /project-portfolio/<market|slug> — market listing or project detail
 *   /careers/<slug>                  — job detail
 *   /our-company/announcements/<slug>— announcement detail
 *   everything else                  — sitePages doc lookup by `path`
 */
export default async function SiteCatchAll({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const path = "/" + slug.join("/");
  const last = slug[slug.length - 1];

  // /project-portfolio/<slug> — project detail, or a market listing
  if (slug[0] === "project-portfolio" && slug.length === 2) {
    if (MARKETS.includes(last as SiteMarket)) {
      const projects = await getSiteProjects(last as SiteMarket);
      return (
        <div className="max-w-6xl mx-auto px-6 py-12">
          <h1 className="text-3xl font-bold capitalize">{last.replace("-", " ")} Projects</h1>
          <p className="mt-2 text-zinc-600">
            <a href="/project-portfolio" className="text-red-700 hover:underline">← All projects</a>
          </p>
          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
            {projects.map((p) => (
              <ProjectCard key={p.id} p={p} />
            ))}
            {projects.length === 0 && <p className="text-zinc-500">No published projects in this market yet.</p>}
          </div>
        </div>
      );
    }
    const project = await getSiteProject(last);
    if (!project) notFound();
    return <ProjectDetail p={project} />;
  }

  // /careers/<slug> — job detail
  if (slug[0] === "careers" && slug.length === 2) {
    if (!adminDb) notFound();
    const snap = await adminDb
      .collection(COLLECTIONS.SITE_JOBS)
      .where("slug", "==", last)
      .where("status", "==", "published")
      .limit(2)
      .get();
    const doc = snap.docs[0];
    if (!doc) notFound();
    return <JobDetail j={JSON.parse(JSON.stringify({ ...(doc.data() as SiteJobDoc), id: doc.id }))} />;
  }

  // /our-company/announcements/<slug> — announcement detail
  if (slug[0] === "our-company" && slug[1] === "announcements" && slug.length === 3) {
    if (!adminDb) notFound();
    const snap = await adminDb
      .collection(COLLECTIONS.SITE_ANNOUNCEMENTS)
      .where("slug", "==", last)
      .where("status", "==", "published")
      .limit(2)
      .get();
    const doc = snap.docs[0];
    if (!doc) notFound();
    return <AnnouncementDetail a={JSON.parse(JSON.stringify({ ...(doc.data() as SiteAnnouncementDoc), id: doc.id }))} />;
  }

  // generic sitePages lookup by path
  const page = await getSitePage(path);
  if (!page) notFound();
  const Template = PAGE_TEMPLATES[page.pageType] ?? PAGE_TEMPLATES.content;
  const ctx = await loadSiteCtx(siteDataNeeds(page.sections));
  const marketProjects =
    page.pageType === "market" && page.market ? (await getSiteProjects(page.market)).slice(0, 6) : undefined;
  return <Template doc={page} ctx={ctx} marketProjects={marketProjects} />;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string[] }> }): Promise<Metadata> {
  const { slug } = await params;
  const path = "/" + slug.join("/");
  const page = await getSitePage(path).catch(() => null);
  if (page) {
    return {
      title: page.seo?.title ?? page.title,
      description: page.seo?.description ?? page.summary,
      openGraph: page.seo?.ogImage ? { images: [page.seo.ogImage] } : undefined,
    };
  }
  const project = slug[0] === "project-portfolio" ? await getSiteProject(slug[1]).catch(() => null) : null;
  if (project) return { title: project.seo?.title ?? project.title, description: project.seo?.description ?? project.summary };
  return { title: "Adams Electric" };
}
