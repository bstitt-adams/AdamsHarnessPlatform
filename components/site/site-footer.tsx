import Link from "next/link";
import type { SiteNavItem } from "@/lib/schema";

/** Corporate site footer — nav columns + partner links from the siteNav doc. */
export function SiteFooter({
  nav,
  partners,
  phone,
  contactLine,
}: {
  nav: SiteNavItem[];
  partners?: { name: string; url?: string; logo?: string }[];
  phone?: string;
  contactLine?: string;
}) {
  return (
    <footer className="bg-zinc-900 text-zinc-300 mt-auto">
      <div className="max-w-6xl mx-auto px-6 py-12 grid grid-cols-2 md:grid-cols-4 gap-8">
        {nav.slice(0, 4).map((col) => (
          <div key={col.label}>
            <div className="font-semibold text-white mb-3">{col.label}</div>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href={col.path} className="hover:text-white">
                  Overview
                </Link>
              </li>
              {(col.children ?? []).map((c) => (
                <li key={c.path}>
                  <Link href={c.path} className="hover:text-white">
                    {c.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {partners?.length ? (
        <div className="border-t border-zinc-800">
          <div className="max-w-6xl mx-auto px-6 py-6 flex flex-wrap items-center gap-x-8 gap-y-3 text-sm">
            {partners.map((p) =>
              p.url ? (
                <a key={p.name} href={p.url} target="_blank" rel="noreferrer" className="hover:text-white">
                  {p.name}
                </a>
              ) : (
                <span key={p.name}>{p.name}</span>
              ),
            )}
          </div>
        </div>
      ) : null}
      <div className="border-t border-zinc-800">
        <div className="max-w-6xl mx-auto px-6 py-6 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span>© {new Date().getFullYear()} Adams Electric Company. All Rights Reserved.</span>
          <span className="flex gap-4">
            {phone ? <a href={`tel:${phone}`} className="hover:text-white">{phone}</a> : null}
            {contactLine ? <span>{contactLine}</span> : null}
          </span>
        </div>
      </div>
    </footer>
  );
}
