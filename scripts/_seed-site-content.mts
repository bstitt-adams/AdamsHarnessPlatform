/**
 * Corporate site content migration — scrapes adams-electric.com (Drupal) into
 * reviewable JSON, then imports as DRAFT docs into the site* collections.
 *
 * Usage:
 *   npx tsx scripts/_seed-site-content.mts --scrape   # fetch → scripts/site-import/*.json
 *   npx tsx scripts/_seed-site-content.mts --import   # reviewed JSON → draft docs (+images to Storage site/)
 *   npx tsx scripts/_seed-site-content.mts --all      # scrape then import
 *
 * Every imported doc is status:"draft" + migrationSource:<original URL> —
 * publish per-page in /portal/admin/site after eyeballing.
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}

const BASE = "https://adams-electric.com";
const OUT_DIR = "scripts/site-import";
const args = process.argv.slice(2);
const doScrape = args.includes("--scrape") || args.includes("--all") || !args.includes("--import");
const doImport = args.includes("--import") || args.includes("--all");

const SECTION_SEEDS = [
  "/our-company", "/our-company/our-story", "/our-company/our-team", "/our-company/community",
  "/our-company/announcements", "/services", "/markets", "/project-portfolio", "/projects-map",
  "/technology", "/safety", "/careers", "/contact", "/awards", "/integrated-project-delivery",
  "/internship-program", "/adams-electric-apprenticeship-program",
  // announcement listing pages (pagination is query-only — not discovered by BFS)
  "/employees/announcements", "/employees/announcements?page=1", "/employees/announcements?page=2",
  "/employees/announcements?page=3",
];

interface ScrapeResult {
  url: string;
  path: string;
  collection: "pages" | "projects" | "jobs" | "announcements";
  pageType?: string;
  market?: string;
  title: string;
  summary?: string;
  bodyMd: string;
  heroImage?: string;
  gallery?: string[];
  facts?: { sqft?: string; value?: string; year?: string; gc?: string };
  location?: string;
  date?: string;
  images: string[];
}

const MARKET_SLUGS = ["industrial", "healthcare", "commercial", "institutional", "government", "pharmaceutical", "mission-critical"];

function marketFrom(text: string): string | undefined {
  const t = text.toLowerCase();
  if (t.includes("mission")) return "mission-critical";
  return MARKET_SLUGS.find((m) => t.includes(m));
}

function classify(path: string): ScrapeResult["collection"] | "skip" {
  if (path.includes("?")) return "skip"; // listing/pagination — link discovery only
  const p = path.toLowerCase();
  if (p.startsWith("/node/") || p.startsWith("/user") || p.startsWith("/search") || p.startsWith("/admin") || p.startsWith("/system/")) return "skip";
  if (/\.(jpg|jpeg|png|gif|svg|webp|pdf|css|js|ico)$/i.test(p)) return "skip";
  // project detail is /project-portfolio/<market>/<slug> (3 segments);
  // /project-portfolio/<market> is a market index — rendered by projectsGrid, not a doc
  if (/^\/project-portfolio\/[^/]+\/[^/]+/.test(p)) return "projects";
  if (p.startsWith("/project-portfolio")) return "skip";
  if (p === "/projects-map") return "skip"; // dedicated map route — no doc needed
  if (p.startsWith("/employees/announcements/")) return "announcements";
  if (p === "/employees/announcements" || p === "/our-company/announcements") return "pages";
  if (p.startsWith("/careers/") && p !== "/careers") return "jobs";
  return "pages";
}

function pageTypeFor(path: string): string {
  const p = path.toLowerCase();
  if (p.startsWith("/services")) return "service";
  if (p.startsWith("/markets")) return "market";
  if (p.startsWith("/technology")) return "technology";
  if (p.startsWith("/safety")) return "safety";
  if (p.startsWith("/our-company") || p.startsWith("/contact") || p === "/awards") return "company";
  return "content";
}

// ── HTML helpers ──────────────────────────────────────────────────────
function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function htmlToMd(html: string): string {
  let s = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<img[^>]*src="([^"]+)"[^>]*alt="([^"]*)"[^>]*\/?>/gi, (_m, src, alt) => `![${alt || ""}](${src})`);
  s = s.replace(/<img[^>]*src="([^"]+)"[^>]*\/?>/gi, (_m, src) => `![](${src})`);
  for (let i = 6; i >= 1; i--) {
    s = s.replace(new RegExp(`<h${i}[^>]*>([\\s\\S]*?)</h${i}>`, "gi"), (_m, t) => `\n\n${"#".repeat(i)} ${stripTags(t)}\n\n`);
  }
  s = s.replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href, t) => `[${stripTags(t) || href}](${href})`);
  s = s.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, t) => `\n- ${stripTags(t).trim()}`);
  s = s.replace(/<\/?[ou]l[^>]*>/gi, "\n");
  s = s.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner) => `**${stripTags(inner)}**`);
  s = s.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner) => `*${stripTags(inner)}*`);
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|section|article|blockquote)>/gi, "\n\n");
  return stripTags(s)
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'")
    .replace(/\n{3,}/g, "\n\n").replace(/[ \t]+\n/g, "\n").trim();
}

// Listing/index paths: fetched for link discovery but produce no doc
function isListingPath(path: string): boolean {
  const p = path.toLowerCase();
  return p.startsWith("/project-portfolio") || p.startsWith("/employees/announcements") || p === "/our-company/announcements" || p.startsWith("/markets");
}

// Content region for regular pages: block-system-main → node body
function pageBody(html: string): string {
  const marker = html.indexOf('id="block-system-main"');
  if (marker < 0) return "";
  const start = html.indexOf(">", marker) + 1;
  const end = html.indexOf('id="subfooter"', start);
  return htmlToMd(html.slice(start, end > start ? end : start + 60000));
}

// Project pages render in region-feature with structured views fields
function projectFields(html: string): Partial<ScrapeResult> {
  const fs = html.indexOf("region-feature");
  const fe = html.indexOf('id="main-wrapper"', fs);
  const seg = fs > -1 ? html.slice(fs, fe > fs ? fe : fs + 60000) : "";
  const g = (re: RegExp) => seg.match(re)?.[1] ?? "";
  const market = marketFrom(g(/views-field-field-project-category[\s\S]*?field-content">[\s\S]*?>([^<]+)</));
  const location = stripTags(g(/views-field-nothing[\s\S]*?<h3>([\s\S]*?)<\/h3>/));
  const hero = g(/views-field-nothing[\s\S]*?<img[^>]*src="([^"]+)"/);
  const gallery = [...seg.matchAll(/data-colorbox-gallery[^>]*href="([^"]+)"|href="([^"]+)"[^>]*data-colorbox-gallery/g)]
    .map((m) => m[1] ?? m[2])
    .filter(Boolean);
  const tw = g(/class="text-wrapper">([\s\S]*?)<\/div>/);
  const facts: ScrapeResult["facts"] = {};
  const factLines = [...tw.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => stripTags(m[1])).filter(Boolean);
  for (const line of factLines) {
    if (/general contractor[:\s]/i.test(line)) facts.gc = line.replace(/general contractor[:\s]*/i, "");
    else if (/\bSF\b|sq\.?\s?ft|square f/i.test(line)) facts.sqft = line;
    else if (/\b(19|20)\d{2}\b/.test(line) && !facts.year) facts.year = line.match(/\b(19|20)\d{2}\b/)![0];
    else if (/\$|value|cost/i.test(line)) facts.value = line;
  }
  const desc = g(/views-field-field-description[\s\S]*?field-content">([\s\S]*?)<\/div>/);
  const body = [htmlToMd(desc), ...factLines.filter((l) => !/download pdf/i.test(l))].filter(Boolean).join("\n\n");
  return { market, location: location || undefined, heroImage: hero || undefined, gallery: gallery.length ? gallery : undefined, facts: Object.keys(facts).length ? facts : undefined, bodyMd: body };
}

function collectLinks(html: string): string[] {
  const out: string[] = [];
  const re = /href="([^"#]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    let href = m[1];
    if (href.startsWith(BASE)) href = href.slice(BASE.length);
    if (!href.startsWith("/") || href.startsWith("//")) continue;
    out.push(href.replace(/\/$/, "") || "/");
  }
  return out;
}

function collectImages(html: string): string[] {
  return [...new Set([...html.matchAll(/(?:src|data-src)="((?:https?:\/\/adams-electric\.com)?\/sites\/[^"#?]+)"/gi)].map((m) => m[1]))];
}

function titleOf(html: string): string {
  const m = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) ?? html.match(/<h2[^>]*class="field-content"[^>]*>([\s\S]*?)<\/h2>/i) ?? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? stripTags(m[1]).replace(/\s*\|\s*Adams Electric.*$/i, "") : "";
}

function slugify(s: string): string {
  return decodeURIComponent(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
}

// ── Phase 1: scrape ───────────────────────────────────────────────────
async function scrape() {
  mkdirSync(OUT_DIR, { recursive: true });
  const seen = new Set<string>();
  const queue = [...SECTION_SEEDS];
  let scraped = 0;

  while (queue.length && scraped < 120) {
    const path = queue.shift()!;
    if (seen.has(path)) continue;
    seen.add(path);

    let html: string;
    try {
      const res = await fetch(BASE + path, { redirect: "follow" });
      if (!res.ok) { console.log(`  ${res.status} ${path}`); continue; }
      if (!(res.headers.get("content-type") ?? "").includes("html")) continue;
      html = await res.text();
    } catch (e) {
      console.log(`  ERR ${path}: ${e instanceof Error ? e.message : e}`);
      continue;
    }

    for (const href of collectLinks(html)) {
      if (!seen.has(href) && (classify(href) !== "skip" || isListingPath(href))) queue.push(href);
    }

    const collection = classify(path);
    if (collection === "skip") continue;
    const title = titleOf(html);
    if (!title) { console.log(`  ? no title ${path}`); continue; }

    const proj = collection === "projects" ? projectFields(html) : {};
    const images = collectImages(html);
    const r: ScrapeResult = {
      url: BASE + path,
      path: decodeURIComponent(path),
      collection,
      pageType: collection === "pages" ? pageTypeFor(path) : undefined,
      market: collection === "projects" ? proj.market : collection === "pages" && pageTypeFor(path) === "market" ? marketFrom(path) : undefined,
      title,
      bodyMd: collection === "projects" ? proj.bodyMd ?? "" : pageBody(html),
      heroImage: proj.heroImage ?? images.find((i) => !/logo|mark|icon|factory\.jpg/i.test(i)),
      gallery: proj.gallery,
      facts: proj.facts,
      location: proj.location,
      images,
    };
    const fname = `${r.collection}-${slugify(path.split("/").filter(Boolean).pop() ?? "index")}.json`;
    writeFileSync(join(OUT_DIR, fname), JSON.stringify(r, null, 2));
    scraped++;
    console.log(`  ✓ ${r.collection.padEnd(13)} ${path} → ${fname} (${r.bodyMd.length} chars${r.market ? `, ${r.market}` : ""})`);
  }
  console.log(`\nScraped ${scraped} pages → ${OUT_DIR}/ — REVIEW the JSON before --import`);
}

// ── Phase 2: import ───────────────────────────────────────────────────
const DEFAULT_NAV = {
  nav: [
    {
      label: "Our Company", path: "/our-company",
      children: [
        { label: "Mission Statement", path: "/our-company/mission-statement" },
        { label: "History", path: "/our-company/history" },
        { label: "Why Adams?", path: "/our-company/why-adams" },
        { label: "Awards", path: "/awards" },
        { label: "Announcements", path: "/our-company/announcements" },
        { label: "Contact", path: "/contact" },
      ],
    },
    {
      label: "Services", path: "/services",
      children: [
        { label: "Preconstruction", path: "/services/pre-construction" },
        { label: "Design-Build / Design-Assist", path: "/services/design-builddesign-assist" },
        { label: "BIM / Virtual Design", path: "/services/bimvirtual-design" },
        { label: "Integrated Project Delivery", path: "/integrated-project-delivery" },
        { label: "PreFabrication", path: "/services/pre-fabrication" },
        { label: "Maintenance", path: "/services/maintenance-for-clients" },
      ],
    },
    { label: "Markets", path: "/markets", children: MARKET_SLUGS.map((m) => ({ label: m.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), path: `/markets/${m}` })) },
    { label: "Project Portfolio", path: "/project-portfolio" },
    { label: "Technology", path: "/technology" },
    { label: "Safety", path: "/safety" },
    {
      label: "Careers", path: "/careers",
      children: [
        { label: "Career Opportunities", path: "/careers" },
        { label: "Internships", path: "/internship-program" },
        { label: "Apprenticeships", path: "/adams-electric-apprenticeship-program" },
      ],
    },
  ],
  phone: "336-349-6283",
  contactLine: "Adams Electric Company — Southeastern US electrical construction services",
};

async function mirrorImage(srcPath: string): Promise<string | undefined> {
  try {
    const { adminStorage } = await import("../lib/firebase-admin");
    if (!adminStorage) return undefined;
    const url = srcPath.startsWith("http") ? srcPath : BASE + srcPath;
    const res = await fetch(url);
    if (!res.ok) return undefined;
    const buf = Buffer.from(await res.arrayBuffer());
    const name = `site/${decodeURIComponent(srcPath.split("/").pop() ?? "img").replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const file = adminStorage.bucket().file(name);
    await file.save(buf, { contentType: res.headers.get("content-type") ?? "image/jpeg" });
    await file.makePublic().catch(() => {});
    return `https://storage.googleapis.com/${adminStorage.bucket().name}/${name}`;
  } catch {
    return undefined;
  }
}

async function importJson() {
  const { adminDb } = await import("../lib/firebase-admin");
  const { COLLECTIONS } = await import("../lib/schema");
  const { Timestamp } = await import("../lib/db/admin-shim");
  if (!adminDb) throw new Error("adminDb unavailable");
  if (!existsSync(OUT_DIR)) throw new Error(`No ${OUT_DIR} — run --scrape first`);

  const colMap = {
    pages: COLLECTIONS.SITE_PAGES,
    projects: COLLECTIONS.SITE_PROJECTS,
    jobs: COLLECTIONS.SITE_JOBS,
    announcements: COLLECTIONS.SITE_ANNOUNCEMENTS,
  } as const;

  // ensure siteNav/main exists
  const navRef = adminDb.collection(COLLECTIONS.SITE_NAV).doc("main");
  if (!(await navRef.get()).exists) {
    await navRef.set({ id: "main", ...DEFAULT_NAV, updatedAt: Timestamp.now() });
    console.log("  + siteNav/main seeded");
  }

  let count = 0;
  for (const fname of readdirSync(OUT_DIR).filter((f) => f.endsWith(".json"))) {
    const r = JSON.parse(readFileSync(join(OUT_DIR, fname), "utf8")) as ScrapeResult;
    const slug = slugify(r.path.split("/").filter(Boolean).pop() ?? "index");
    const hero = r.heroImage ? await mirrorImage(r.heroImage) : undefined;
    const gallery = r.gallery?.length
      ? (await Promise.all(r.gallery.slice(0, 12).map(mirrorImage))).filter((x): x is string => Boolean(x))
      : undefined;

    const base = {
      slug,
      title: r.title,
      summary: r.summary,
      bodyMd: r.bodyMd,
      heroImage: hero ?? r.heroImage,
      status: "draft" as const,
      migrationSource: r.url,
      updatedAt: Timestamp.now(),
    };
    const extra =
      r.collection === "pages"
        ? { path: r.path, pageType: r.pageType ?? "content", market: r.market }
        : r.collection === "projects"
          ? { market: r.market ?? "commercial", location: r.location, gallery, facts: r.facts }
          : r.collection === "announcements"
            ? { date: r.date }
            : {};

    const col = colMap[r.collection];
    const existing = await adminDb.collection(col).where("slug", "==", slug).limit(1).get();
    if (existing.docs.length) {
      await adminDb.collection(col).doc(existing.docs[0].id).update({ ...base, ...extra });
      console.log(`  ↻ ${r.collection}/${slug}`);
    } else {
      await adminDb.collection(col).add({ ...base, ...extra, createdAt: Timestamp.now() });
      console.log(`  + ${r.collection}/${slug}`);
    }
    count++;
  }
  console.log(`\nImported ${count} docs as DRAFTS — publish in /portal/admin/site`);
}

if (doScrape) await scrape();
if (doImport) await importJson();
process.exit(0);
