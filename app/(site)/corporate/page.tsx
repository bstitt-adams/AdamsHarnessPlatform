import type { Metadata } from "next";
import { getSitePage, getSiteProjects, getSiteAnnouncements, loadSiteCtx, siteDataNeeds } from "@/lib/site/data";
import { SiteSections } from "@/lib/site/blocks";
import { ProjectCard } from "@/components/site/page-templates";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Adams Electric — Southeast US Electrical Construction Services",
  description:
    "Since 1928, Adams Electric has delivered electrical construction across the Southeast — preconstruction, design-build, BIM, prefabrication, and mission-critical expertise.",
};

/**
 * Corporate homepage — preview mount at /corporate while the funnel owns /.
 * Content: the sitePages doc with path "/" (seeded from the Drupal homepage)
 * composes hero + sections; portfolio + announcements append automatically.
 */
export default async function CorporateHome() {
  const page = await getSitePage("/");
  const [projects, announcements] = await Promise.all([getSiteProjects(), getSiteAnnouncements(4)]);
  const needs = siteDataNeeds(page?.sections);
  needs.add("projects");
  needs.add("announcements");
  const ctx = await loadSiteCtx(needs);
  ctx.projects = projects;
  ctx.announcements = announcements;

  return (
    <>
      {page ? (
        <SiteSections blocks={page.sections} ctx={ctx} />
      ) : (
        <section className="bg-zinc-900 text-white py-24 px-6 text-center">
          <h1 className="text-4xl md:text-5xl font-bold">Adams Electric</h1>
          <p className="mt-4 text-lg text-zinc-300 max-w-2xl mx-auto">
            Southeast US electrical construction services since 1928.
          </p>
          <Link href="/project-portfolio" className="inline-block mt-8 px-6 py-3 bg-red-700 rounded font-semibold">
            View Our Work
          </Link>
        </section>
      )}
      {page?.bodyMd ? null : null}
      <section className="max-w-6xl mx-auto px-6 py-12">
        <h2 className="text-2xl font-bold mb-6">Featured Projects</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
          {projects.slice(0, 6).map((p) => (
            <ProjectCard key={p.id} p={p} />
          ))}
          {projects.length === 0 && <p className="text-zinc-500">Projects coming soon.</p>}
        </div>
      </section>
      {announcements.length ? (
        <section className="bg-zinc-50 py-12">
          <div className="max-w-3xl mx-auto px-6">
            <h2 className="text-2xl font-bold mb-6">Announcements</h2>
            <ul className="divide-y">
              {announcements.map((a) => (
                <li key={a.id} className="py-3">
                  <Link href={`/our-company/announcements/${a.slug}`} className="font-semibold hover:text-red-700">
                    {a.title}
                  </Link>
                  {a.date ? <div className="text-sm text-zinc-500">{a.date}</div> : null}
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}
    </>
  );
}
