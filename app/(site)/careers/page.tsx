import type { Metadata } from "next";
import Link from "next/link";
import { getSiteJobs, getSitePage } from "@/lib/site/data";
import { JobList } from "@/components/site/page-templates";

export const metadata: Metadata = {
  title: "Careers | Adams Electric",
  description: "Career opportunities, internships, and apprenticeships at Adams Electric.",
};

export default async function CareersIndex() {
  const [jobs, page] = await Promise.all([getSiteJobs(), getSitePage("/careers")]);
  const fullTime = jobs.filter((j) => j.type === "full-time" || !j.type);
  const internships = jobs.filter((j) => j.type === "internship");
  const apprenticeships = jobs.filter((j) => j.type === "apprenticeship");

  return (
    <div className="max-w-3xl mx-auto px-6 py-12">
      <h1 className="text-3xl font-bold">Careers at Adams Electric</h1>
      {page?.summary ? <p className="mt-3 text-lg text-zinc-600">{page.summary}</p> : (
        <p className="mt-3 text-lg text-zinc-600">
          Build your career with a third-generation, family-owned electrical contractor.
        </p>
      )}
      <h2 className="text-xl font-semibold mt-10 mb-4">Open Positions</h2>
      {fullTime.length ? <JobList jobs={fullTime} /> : <p className="text-zinc-500">No open positions right now — check back soon.</p>}
      <h2 className="text-xl font-semibold mt-10 mb-4">
        <Link href="/internship-program" className="hover:text-red-700">Internships</Link>
      </h2>
      {internships.length ? <JobList jobs={internships} /> : <p className="text-zinc-500">See the internship program page for details.</p>}
      <h2 className="text-xl font-semibold mt-10 mb-4">
        <Link href="/adams-electric-apprenticeship-program" className="hover:text-red-700">Apprenticeships</Link>
      </h2>
      {apprenticeships.length ? <JobList jobs={apprenticeships} /> : <p className="text-zinc-500">See the apprenticeship program page for details.</p>}
    </div>
  );
}
