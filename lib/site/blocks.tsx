/**
 * Site block registry — composable sections rendered on site pages.
 *
 * EXTENDING THE SITE: add a component here (or in components/site/) and one
 * BLOCK_REGISTRY entry; pages can then use it in their sections[] array and
 * the admin sections editor accepts the type name. New page templates follow
 * the same pattern in components/site/.
 */
import Link from "next/link";
import type { ComponentType } from "react";
import ReactMarkdown from "react-markdown";
import type { SiteBlock, SiteProjectDoc, SiteAnnouncementDoc } from "@/lib/schema";
import type { SiteCtx } from "./data";

type P = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

function HeroBlock({ props }: { props: P }) {
  return (
    <section
      className="relative bg-zinc-900 text-white py-24 px-6 bg-cover bg-center"
      style={props.image ? { backgroundImage: `url(${str(props.image)})` } : undefined}
    >
      <div className="absolute inset-0 bg-black/50" />
      <div className="relative max-w-5xl mx-auto text-center">
        <h1 className="text-4xl md:text-5xl font-bold mb-4">{str(props.title)}</h1>
        {props.subtitle ? <p className="text-lg md:text-xl text-zinc-200">{str(props.subtitle)}</p> : null}
        {props.ctaLabel && props.ctaHref ? (
          <Link
            href={str(props.ctaHref)}
            className="inline-block mt-8 px-6 py-3 bg-red-700 hover:bg-red-800 rounded font-semibold"
          >
            {str(props.ctaLabel)}
          </Link>
        ) : null}
      </div>
    </section>
  );
}

function RichTextBlock({ props }: { props: P }) {
  return (
    <section className="max-w-3xl mx-auto px-6 py-10 prose prose-zinc">
      <ReactMarkdown>{str(props.text)}</ReactMarkdown>
    </section>
  );
}

function StatsBlock({ props }: { props: P }) {
  const items = Array.isArray(props.items) ? (props.items as { value?: string; label?: string }[]) : [];
  return (
    <section className="bg-zinc-100 py-12 px-6">
      <div className="max-w-5xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
        {items.map((s, i) => (
          <div key={i}>
            <div className="text-3xl md:text-4xl font-bold text-red-700">{s.value}</div>
            <div className="text-sm text-zinc-600 mt-1">{s.label}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function CtaBlock({ props }: { props: P }) {
  return (
    <section className="bg-red-700 text-white py-14 px-6 text-center">
      <h2 className="text-2xl md:text-3xl font-bold mb-3">{str(props.heading)}</h2>
      {props.text ? <p className="max-w-2xl mx-auto text-red-100">{str(props.text)}</p> : null}
      {props.buttonLabel && props.buttonHref ? (
        <Link
          href={str(props.buttonHref)}
          className="inline-block mt-6 px-6 py-3 bg-white text-red-700 rounded font-semibold"
        >
          {str(props.buttonLabel)}
        </Link>
      ) : null}
    </section>
  );
}

function FaqBlock({ props }: { props: P }) {
  const items = Array.isArray(props.items) ? (props.items as { q?: string; a?: string }[]) : [];
  return (
    <section className="max-w-3xl mx-auto px-6 py-10">
      {props.heading ? <h2 className="text-2xl font-bold mb-6">{str(props.heading)}</h2> : null}
      <div className="divide-y">
        {items.map((f, i) => (
          <details key={i} className="py-3">
            <summary className="font-medium cursor-pointer">{f.q}</summary>
            <p className="mt-2 text-zinc-600">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function GalleryBlock({ props }: { props: P }) {
  const images = Array.isArray(props.images) ? (props.images as string[]) : [];
  return (
    <section className="max-w-5xl mx-auto px-6 py-10">
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        {images.map((src, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={src} alt={str(props.alt) || `Gallery image ${i + 1}`} className="rounded object-cover w-full h-48" />
        ))}
      </div>
    </section>
  );
}

function TeamGridBlock({ ctx }: { ctx?: SiteCtx }) {
  const members = ctx?.members ?? [];
  return (
    <section className="max-w-5xl mx-auto px-6 py-10">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
        {members.map((m) => (
          <div key={m.id} className="text-center">
            {m.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={m.avatar} alt={`${m.firstName} ${m.lastName}`} className="w-24 h-24 rounded-full mx-auto object-cover" />
            ) : (
              <div className="w-24 h-24 rounded-full mx-auto bg-zinc-200 flex items-center justify-center text-xl font-bold text-zinc-500">
                {m.firstName[0]}{m.lastName[0]}
              </div>
            )}
            <div className="mt-2 font-medium">{m.firstName} {m.lastName}</div>
            {m.title ? <div className="text-sm text-zinc-500">{m.title}</div> : null}
          </div>
        ))}
      </div>
    </section>
  );
}

function FormEmbedBlock({ props }: { props: P }) {
  const slug = str(props.formSlug);
  return (
    <section className="max-w-3xl mx-auto px-6 py-10 text-center">
      {props.heading ? <h2 className="text-2xl font-bold mb-4">{str(props.heading)}</h2> : null}
      <Link href={`/forms/${slug}`} className="inline-block px-6 py-3 bg-red-700 text-white rounded font-semibold">
        {str(props.label) || "Open form"}
      </Link>
    </section>
  );
}

function ProjectsGridBlock({ props, ctx }: { props: P; ctx?: SiteCtx }) {
  const market = str(props.market);
  const limit = typeof props.limit === "number" ? props.limit : 6;
  const projects = (ctx?.projects ?? [])
    .filter((p) => !market || p.market === market || (market === "mission-critical" && p.missionCritical))
    .slice(0, limit);
  return (
    <section className="max-w-6xl mx-auto px-6 py-10">
      {props.heading ? <h2 className="text-2xl font-bold mb-6">{str(props.heading)}</h2> : null}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
        {projects.map((p: SiteProjectDoc) => (
          <Link key={p.id} href={`/project-portfolio/${p.slug}`} className="group block">
            {p.heroImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.heroImage} alt={p.title} className="w-full h-48 object-cover rounded group-hover:opacity-90" />
            ) : (
              <div className="w-full h-48 bg-zinc-200 rounded" />
            )}
            <div className="mt-2 font-semibold group-hover:text-red-700">{p.title}</div>
            {p.location ? <div className="text-sm text-zinc-500">{p.location}</div> : null}
          </Link>
        ))}
      </div>
    </section>
  );
}

function AnnouncementsFeedBlock({ props, ctx }: { props: P; ctx?: SiteCtx }) {
  const limit = typeof props.limit === "number" ? props.limit : 5;
  const items = (ctx?.announcements ?? []).slice(0, limit);
  return (
    <section className="max-w-3xl mx-auto px-6 py-10">
      {props.heading ? <h2 className="text-2xl font-bold mb-6">{str(props.heading)}</h2> : null}
      <ul className="space-y-4">
        {items.map((a: SiteAnnouncementDoc) => (
          <li key={a.id} className="border-b pb-3">
            <div className="font-semibold">{a.title}</div>
            {a.date ? <div className="text-sm text-zinc-500">{a.date}</div> : null}
            {a.summary ? <p className="text-sm text-zinc-600 mt-1">{a.summary}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function QuoteBannerBlock({ props }: { props: P }) {
  return (
    <section className="bg-zinc-800 text-white py-14 px-6 text-center">
      <blockquote className="max-w-3xl mx-auto text-xl md:text-2xl italic">
        &ldquo;{str(props.quote)}&rdquo;
      </blockquote>
      {props.attribution ? <div className="mt-4 text-zinc-400">— {str(props.attribution)}</div> : null}
    </section>
  );
}

function ImageTextBlock({ props }: { props: P }) {
  const right = props.imageSide === "right";
  return (
    <section className="max-w-5xl mx-auto px-6 py-10 grid md:grid-cols-2 gap-8 items-center">
      {props.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={str(props.image)} alt={str(props.alt) || str(props.title)} className={`rounded w-full object-cover ${right ? "md:order-2" : ""}`} />
      ) : null}
      <div className={right ? "md:order-1" : ""}>
        {props.title ? <h2 className="text-2xl font-bold mb-4">{str(props.title)}</h2> : null}
        <div className="prose prose-zinc">
          <ReactMarkdown>{str(props.text)}</ReactMarkdown>
        </div>
      </div>
    </section>
  );
}

export const BLOCK_REGISTRY: Record<
  string,
  ComponentType<{ props: P; ctx?: SiteCtx }>
> = {
  hero: HeroBlock,
  richText: RichTextBlock,
  stats: StatsBlock,
  cta: CtaBlock,
  faq: FaqBlock,
  gallery: GalleryBlock,
  teamGrid: TeamGridBlock,
  formEmbed: FormEmbedBlock,
  projectsGrid: ProjectsGridBlock,
  announcementsFeed: AnnouncementsFeedBlock,
  quoteBanner: QuoteBannerBlock,
  imageText: ImageTextBlock,
};

/** Render a page's sections[] through the registry; unknown types are skipped. */
export function SiteSections({ blocks, ctx }: { blocks?: SiteBlock[]; ctx?: SiteCtx }) {
  if (!blocks?.length) return null;
  return (
    <>
      {blocks.map((b, i) => {
        const C = BLOCK_REGISTRY[b.type];
        return C ? <C key={i} props={b.props ?? {}} ctx={ctx} /> : null;
      })}
    </>
  );
}
