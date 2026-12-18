import type { Metadata } from "next";
import { getSiteProjects } from "@/lib/site/data";
import { ProjectsMap } from "@/components/site/projects-map";

export const metadata: Metadata = {
  title: "Projects Map | Adams Electric",
  description: "Where Adams Electric builds — project locations across the Southeast.",
};

export default async function ProjectsMapPage() {
  const projects = await getSiteProjects();
  const withCoords = projects.filter((p) => typeof p.lat === "number" && typeof p.lng === "number");
  return (
    <div className="max-w-6xl mx-auto px-6 py-12">
      <h1 className="text-3xl font-bold">Projects Map</h1>
      <p className="mt-2 text-zinc-600">
        {withCoords.length} of {projects.length} published projects have map coordinates — add lat/lng in the site admin to pin more.
      </p>
      <div className="mt-6">
        <ProjectsMap projects={projects} />
      </div>
    </div>
  );
}
