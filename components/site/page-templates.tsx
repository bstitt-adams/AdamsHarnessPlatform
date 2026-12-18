/**
 * Per-type page templates for the site CMS. Each pageType gets a template
 * style; all share the hero + body + sections composition.
 */
import type { JSX } from "react";
import ReactMarkdown from "react-markdown";
import type { SitePageDoc, SiteProjectDoc, SiteJobDoc, SiteAnnouncementDoc } from "@/lib/schema";
import { SiteSections } from "@/lib/site/blocks";
import type { SiteCtx } from "@/lib/site/data";
import Link from "next/link";
import { MapPin } from "lucide-react";

function PageHero({ doc }: { doc: { title: string; summary?: string; heroImage?: string } }) {
  if (doc.heroImage) {
    return (
      <section
        className="relative bg-zinc-900 text-white py-20 px-6 bg-cover bg-center"
        style={{ backgroundImage: `url(${doc.heroImage})` }}
      >
        <div className="absolute inset-0 bg-black/55" />
        <div className="relative max-w-5xl mx-auto">
          <h1 className="text-3xl md:text-4xl font-bold">{doc.title}</h1>
          {doc.summary ? <p className="mt-3 text-lg text-zinc-200 max-w-2xl">{doc.summary}</p> : null}
        </div>
      </section>
    );
  }
  return (
    <header className="border-b">
      <div className="max-w-5xl mx-auto px-6 py-12">
        <h1 className="text-3xl md:text-4xl font-bold">{doc.title}</h1>
        {doc.summary ? <p className="mt-3 text-lg text-zinc-600 max-w-2xl">{doc.summary}</p> : null}
      </div>
    </header>
  );
}

function PageBody({ doc }: { doc: { bodyMd?: string } }) {
  if (!doc.bodyMd) return null;
  return (
    <article className="max-w-3xl mx-auto px-6 py-10 prose prose-zinc">
      <ReactMarkdown>{doc.bodyMd}</ReactMarkdown>
    </article>
  );
}

/** company / safety / content — standard article layout */
export function ContentPageTemplate({ doc, ctx }: { doc: SitePageDoc; ctx?: SiteCtx }) {
  return (
    <>
      <PageHero doc={doc} />
      <PageBody doc={doc} />
      <SiteSections blocks={doc.sections} ctx={ctx} />
    </>
  );
}

/** service — centered with a subtle accent band */
export function ServicePageTemplate({ doc, ctx }: { doc: SitePageDoc; ctx?: SiteCtx }) {
  return (
    <>
      <PageHero doc={doc} />
      <div className="bg-zinc-50 border-b">
        <div className="max-w-5xl mx-auto px-6 py-3 text-sm text-zinc-500">
          <Link href="/services" className="hover:text-red-700">Services</Link>
          <span className="mx-2">/</span>
          <span>{doc.title}</span>
        </div>
      </div>
      <PageBody doc={doc} />
      <SiteSections blocks={doc.sections} ctx={ctx} />
    </>
  );
}

/** market — body then that market's portfolio grid appended */
export function MarketPageTemplate({
  doc,
  ctx,
  marketProjects,
}: {
  doc: SitePageDoc;
  ctx?: SiteCtx;
  marketProjects?: SiteProjectDoc[];
}) {
  return (
    <>
      <PageHero doc={doc} />
      <PageBody doc={doc} />
      {marketProjects?.length ? (
        <section className="max-w-6xl mx-auto px-6 py-10">
          <h2 className="text-2xl font-bold mb-6">Featured {doc.title} Projects</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
            {marketProjects.map((p) => (
              <ProjectCard key={p.id} p={p} />
            ))}
          </div>
        </section>
      ) : null}
      <SiteSections blocks={doc.sections} ctx={ctx} />
    </>
  );
}

/** technology — icon-ish header, two-column-friendly body */
export function TechnologyPageTemplate({ doc, ctx }: { doc: SitePageDoc; ctx?: SiteCtx }) {
  return (
    <>
      <section className="bg-zinc-800 text-white py-16 px-6">
        <div className="max-w-5xl mx-auto">
          <div className="text-sm uppercase tracking-wider text-zinc-400 mb-2">Technology</div>
          <h1 className="text-3xl md:text-4xl font-bold">{doc.title}</h1>
          {doc.summary ? <p className="mt-3 text-lg text-zinc-300 max-w-2xl">{doc.summary}</p> : null}
        </div>
      </section>
      <PageBody doc={doc} />
      <SiteSections blocks={doc.sections} ctx={ctx} />
    </>
  );
}

export const PAGE_TEMPLATES: Record<string, (p: { doc: SitePageDoc; ctx?: SiteCtx; marketProjects?: SiteProjectDoc[] }) => JSX.Element> = {
  company: ContentPageTemplate,
  safety: ContentPageTemplate,
  content: ContentPageTemplate,
  service: ServicePageTemplate,
  market: MarketPageTemplate,
  technology: TechnologyPageTemplate,
};

// ── Project portfolio ──

export function ProjectCard({ p }: { p: SiteProjectDoc }) {
  return (
    <Link href={`/project-portfolio/${p.slug}`} className="group block">
      {p.heroImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.heroImage} alt={p.title} className="w-full h-48 object-cover rounded group-hover:opacity-90" />
      ) : (
        <div className="w-full h-48 bg-zinc-200 rounded" />
      )}
      <div className="mt-2 font-semibold group-hover:text-red-700">{p.title}</div>
      {p.location ? (
        <div className="text-sm text-zinc-500 inline-flex items-center gap-1">
          <MapPin className="h-3 w-3" /> {p.location}
        </div>
      ) : null}
    </Link>
  );
}

export function ProjectDetail({ p }: { p: SiteProjectDoc }) {
  const facts = Object.entries(p.facts ?? {}).filter(([, v]) => v);
  return (
    <>
      <PageHero doc={p} />
      <div className="max-w-5xl mx-auto px-6 py-8 grid md:grid-cols-3 gap-8">
        <article className="md:col-span-2 prose prose-zinc">
          <div className="text-sm text-zinc-500 mb-4 capitalize">
            {p.market.replace("-", " ")}
            {p.location ? ` · ${p.location}` : ""}
          </div>
          <ReactMarkdown>{p.bodyMd ?? ""}</ReactMarkdown>
        </article>
        {facts.length ? (
          <aside className="bg-zinc-50 rounded p-5 h-fit">
            <h3 className="font-semibold mb-3 text-sm uppercase tracking-wide text-zinc-500">Project Facts</h3>
            <dl className="space-y-2 text-sm">
              {facts.map(([k, v]) => (
                <div key={k} className="flex justify-between">
                  <dt className="capitalize text-zinc-500">{k === "sqft" ? "Sq Ft" : k === "gc" ? "GC" : k}</dt>
                  <dd className="font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </aside>
        ) : null}
      </div>
      {p.gallery?.length ? (
        <section className="max-w-5xl mx-auto px-6 pb-12">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            {p.gallery.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={src} alt={`${p.title} ${i + 1}`} className="rounded object-cover w-full h-48" />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

// ── Careers ──

export function JobList({ jobs }: { jobs: SiteJobDoc[] }) {
  return (
    <ul className="divide-y">
      {jobs.map((j) => (
        <li key={j.id} className="py-4 flex items-center justify-between gap-4">
          <div>
            <Link href={`/careers/${j.slug}`} className="font-semibold hover:text-red-700">
              {j.title}
            </Link>
            <div className="text-sm text-zinc-500">
              {[j.location, j.department, j.type === "full-time" ? "Full-time" : j.type].filter(Boolean).join(" · ")}
            </div>
          </div>
          <Link href={`/careers/${j.slug}`} className="text-sm text-red-700 font-medium shrink-0">
            View →
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function JobDetail({ j }: { j: SiteJobDoc }) {
  return (
    <>
      <header className="border-b">
        <div className="max-w-3xl mx-auto px-6 py-12">
          <h1 className="text-3xl font-bold">{j.title}</h1>
          <div className="mt-2 text-zinc-500">
            {[j.location, j.department, j.type === "full-time" ? "Full-time" : j.type].filter(Boolean).join(" · ")}
          </div>
        </div>
      </header>
      <article className="max-w-3xl mx-auto px-6 py-10 prose prose-zinc">
        <ReactMarkdown>{j.bodyMd ?? ""}</ReactMarkdown>
      </article>
      <div className="max-w-3xl mx-auto px-6 pb-12">
        {j.applyUrl ? (
          <a href={j.applyUrl} target="_blank" rel="noreferrer" className="inline-block px-6 py-3 bg-red-700 text-white rounded font-semibold">
            Apply Now
          </a>
        ) : j.applyEmail ? (
          <a href={`mailto:${j.applyEmail}`} className="inline-block px-6 py-3 bg-red-700 text-white rounded font-semibold">
            Apply via Email
          </a>
        ) : null}
      </div>
    </>
  );
}

// ── Announcements ──

export function AnnouncementCard({ a }: { a: SiteAnnouncementDoc }) {
  return (
    <li className="border-b py-4">
      <Link href={`/our-company/announcements/${a.slug}`} className="font-semibold hover:text-red-700">
        {a.title}
      </Link>
      {a.date ? <div className="text-sm text-zinc-500">{a.date}</div> : null}
      {a.summary ? <p className="text-sm text-zinc-600 mt-1">{a.summary}</p> : null}
    </li>
  );
}

export function AnnouncementDetail({ a }: { a: SiteAnnouncementDoc }) {
  return (
    <>
      <header className="border-b">
        <div className="max-w-3xl mx-auto px-6 py-12">
          <h1 className="text-3xl font-bold">{a.title}</h1>
          {a.date ? <div className="mt-2 text-zinc-500">{a.date}</div> : null}
        </div>
      </header>
      <article className="max-w-3xl mx-auto px-6 py-10 prose prose-zinc">
        <ReactMarkdown>{a.bodyMd ?? ""}</ReactMarkdown>
        {a.link ? (
          <p>
            <a href={a.link} target="_blank" rel="noreferrer" className="text-red-700 font-medium">
              Read more →
            </a>
          </p>
        ) : null}
      </article>
    </>
  );
}
