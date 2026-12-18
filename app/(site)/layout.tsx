import { getSiteNav } from "@/lib/site/data";
import { SiteNavbar } from "@/components/site/site-navbar";
import { SiteFooter } from "@/components/site/site-footer";

/**
 * Corporate site chrome — nav tree + footer content from the siteNav "main"
 * doc. Sibling to the (marketing) funnel group; its own navigation.
 */
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const navDoc = await getSiteNav();
  const nav = navDoc?.nav ?? [];
  return (
    <div className="flex min-h-screen flex-col bg-white text-zinc-900">
      <SiteNavbar nav={nav} phone={navDoc?.phone} />
      <main id="main-content" className="flex-1" role="main" tabIndex={-1}>
        {children}
      </main>
      <SiteFooter
        nav={nav}
        partners={navDoc?.footerPartners}
        phone={navDoc?.phone}
        contactLine={navDoc?.contactLine}
      />
    </div>
  );
}
