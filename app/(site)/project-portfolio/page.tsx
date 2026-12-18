import type { Metadata } from "next";
import Link from "next/link";
import { getSiteProjects } from "@/lib/site/data";
import { ProjectCard } from "@/components/site/page-templates";
import type { SiteMarket } from "@/lib/schema";

export const metadata: Metadata = {
  title: "Project Portfolio | Adams Electric",
  description: "Electrical construction projects across healthcare, industrial, commercial, institutional, government, pharmaceutical, and mission-critical markets.",
};

const MARKETS: { slug: SiteMarket; label: string }[] = [
  { slug: "industrial", label: "Industrial" },
  { slug: "healthcare", label: "Healthcare" },
  { slug: "commercial", label: "Commercial" },
  { slug: "institutional", label: "Institutional" },
  { slug: "government", label: "Government" },
  { slug: "pharmaceutical", label: "Pharmaceutical" },
  { slug: "mission-critical", label: "Mission Critical" },
];

export default async function ProjectPortfolioIndex() {
  const projects = await getSiteProjects();
  const counts = new Map<string, number>();
  for (const p of projects) counts.set(p.market, (counts.get(p.market) ?? 0) + 1);

  return (
    <div className="max-w-6xl mx-auto px-6 py-12">
      <h1 className="text-3xl font-bold">Project Portfolio</h1>
      <p className="mt-2 text-zinc-600 max-w-2xl">
        Representative projects across the Southeast. <Link href="/projects-map" className="text-red-700 hover:underline">View projects map →</Link>
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        {MARKETS.map((m) => (
          <Link
            key={m.slug}
            href={`/project-portfolio/${m.slug}`}
            className="px-3 py-1.5 border rounded-full text-sm hover:border-red-700 hover:text-red-700"
          >
            {m.label}{counts.get(m.slug) ? ` (${counts.get(m.slug)})` : ""}
          </Link>
        ))}
      </div>
      <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
        {projects.map((p) => (
          <ProjectCard key={p.id} p={p} />
        ))}
        {projects.length === 0 && <p className="text-zinc-500">No published projects yet.</p>}
      </div>
    </div>
  );
}
