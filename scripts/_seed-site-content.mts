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

// ── URL classification ────────────────────────────────────────────────
const SECTION_SEEDS = [
  "/our-company", "/our-company/our-story", "/our-company/our-team", "/our-company/community", "/our-company/announcements",
  "/services", "/markets", "/project-portfolio", "/projects-map", "/technology", "/safety", "/careers", "/contact",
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
  images: string[];
  fields?: Record<string, string>;
}

const MARKET_SLUGS = ["industrial", "healthcare", "commercial", "institutional", "government", "pharmaceutical", "mission-critical"];

function classify(path: string): ScrapeResult["collection"] | "skip" {
  const p = path.toLowerCase();
  if (p.startsWith("/node/") || p.startsWith("/user") || p.startsWith("/search") || p.startsWith("/admin")) return "skip";
  if (/\.(jpg|jpeg|png|gif|svg|webp|pdf|css|js|ico)$/i.test(p)) return "skip";
  if (p.startsWith("/project-portfolio/") || p.startsWith("/projects/")) return "projects";
  if (p.startsWith("/careers/") && p !== "/careers") return "jobs";
  if (p.startsWith("/our-company/announcements/") || p.startsWith("/announcements/") || p.startsWith("/news/")) return "announcements";
  return "pages";
}

function pageTypeFor(path: string): string {
  const p = path.toLowerCase();
  if (p.startsWith("/services")) return "service";
  if (p.startsWith("/markets")) return "market";
  if (p.startsWith("/technology")) return "technology";
  if (p.startsWith("/safety")) return "safety";
  if (p.startsWith("/our-company") || p === "/contact") return "company";
  return "content";
}

// ── HTML → markdown (crude but reviewable) ────────────────────────────
function extractContent(html: string): string {
  // Prefer Drupal's main content region
  const candidates = [
    /<main[^>]*>([\s\S]*?)<\/main>/i,
    /<div[^>]*class="[^"]*region-content[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i,
    /<article[^>]*>([\s\S]*?)<\/article>/i,
    /<body[^>]*>([\s\S]*?)<\/body>/i,
  ];
  for (const re of candidates) {
    const m = html.match(re);
    if (m && m[1].length > 400) return m[1];
  }
  return html;
}

function htmlToMd(html: string): string {
  let s = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<nav[\s\S]*?<\/nav>/gi, "")
    .replace(/<header[\s\S]*?<\/header>/gi, "")
    .replace(/<footer[\s\S]*?<\/footer>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  // images → markdown
  s = s.replace(/<img[^>]*src="([^"]+)"[^>]*alt="([^"]*)"[^>]*\/?>/gi, (_m, src, alt) => `![${alt || ""}](${src})`);
  s = s.replace(/<img[^>]*src="([^"]+)"[^>]*\/?>/gi, (_m, src) => `![](${src})`);
  // headings
  for (let i = 6; i >= 1; i--) {
    s = s.replace(new RegExp(`<h${i}[^>]*>([\\s\\S]*?)</h${i}>`, "gi"), (_m, t) => `\n\n${"#".repeat(i)} ${stripTags(t)}\n\n`);
  }
  // links
  s = s.replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href, t) => `[${stripTags(t) || href}](${href})`);
  // lists
  s = s.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, t) => `\n- ${stripTags(t).trim()}`);
  s = s.replace(/<\/?[ou]l[^>]*>/gi, "\n");
  // emphasis
  s = s.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner) => `**${stripTags(inner)}**`);
  s = s.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner) => `*${stripTags(inner)}*`);
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|section|article|blockquote)>/gi, "\n\n");
  s = stripTags(s)
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
  return s;
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function collectLinks(html: string): string[] {
  const out: string[] = [];
  const re = /href="([^"#?]+)"/gi;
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
  const out: string[] = [];
  const re = /(?:src|data-src)="(\/sites\/[^"#?]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) out.push(m[1]);
  return [...new Set(out)];
}

function titleOf(html: string): string {
  const m = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) ?? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? stripTags(m[1]).replace(/\s*\|\s*Adams Electric.*$/i, "") : "";
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
}

// ── Phase 1: scrape ───────────────────────────────────────────────────
async function scrape() {
  mkdirSync(OUT_DIR, { recursive: true });
  const seen = new Set<string>();
  const queue = [...SECTION_SEEDS];
  const results: ScrapeResult[] = [];

  while (queue.length && results.length < 80) {
    const path = queue.shift()!;
    if (seen.has(path)) continue;
    seen.add(path);
    if (classify(path) === "skip") continue;

    let html: string;
    try {
      const res = await fetch(BASE + path, { redirect: "follow" });
      if (!res.ok) { console.log(`  ${res.status} ${path}`); continue; }
      const ct = res.headers.get("content-type") ?? "";
      if (!ct.includes("html")) continue;
      html = await res.text();
    } catch (e) {
      console.log(`  ERR ${path}: ${e instanceof Error ? e.message : e}`);
      continue;
    }

    // BFS: discover more same-section pages from nav/content links
    for (const href of collectLinks(html)) {
      if (!seen.has(href) && classify(href) !== "skip" &&
          SECTION_SEEDS.some((s) => href === s || href.startsWith(s.replace(/\/$/, "") + "/"))) {
        queue.push(href);
      }
    }

    const title = titleOf(html);
    if (!title) continue;
    const content = extractContent(html);
    const images = collectImages(content);
    const collection = classify(path);
    if (collection === "skip") continue;
    const seg = path.split("/").filter(Boolean);
    const r: ScrapeResult = {
      url: BASE + path,
      path,
      collection,
      pageType: collection === "pages" ? pageTypeFor(path) : undefined,
      market: pageTypeFor(path) === "market" ? MARKET_SLUGS.find((mk) => path.includes(mk)) : undefined,
      title,
      bodyMd: htmlToMd(content),
      heroImage: images[0],
      images,
    };
    results.push(r);
    const fname = `${r.collection}-${slugify(seg[seg.length - 1] || "index")}.json`;
    writeFileSync(join(OUT_DIR, fname), JSON.stringify(r, null, 2));
    console.log(`  ✓ ${r.collection.padEnd(13)} ${path} → ${fname} (${r.bodyMd.length} chars, ${images.length} imgs)`);
  }
  console.log(`\nScraped ${results.length} pages → ${OUT_DIR}/ — REVIEW the JSON before --import`);
}

// ── Phase 2: import ───────────────────────────────────────────────────
async function mirrorImage(srcPath: string): Promise<string | undefined> {
  try {
    const { adminStorage } = await import("../lib/firebase-admin");
    if (!adminStorage) return undefined;
    const res = await fetch(srcPath.startsWith("http") ? srcPath : BASE + srcPath);
    if (!res.ok) return undefined;
    const buf = Buffer.from(await res.arrayBuffer());
    const name = `site/${srcPath.split("/").pop()}`;
    const file = adminStorage.bucket().file(name);
    await file.save(buf, { contentType: res.headers.get("content-type") ?? "image/jpeg" });
    await file.makePublic().catch(() => {});
    const bucket = adminStorage.bucket().name;
    return `https://storage.googleapis.com/${bucket}/${name}`;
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

  let count = 0;
  for (const fname of readdirSync(OUT_DIR).filter((f) => f.endsWith(".json"))) {
    const r = JSON.parse(readFileSync(join(OUT_DIR, fname), "utf8")) as ScrapeResult;
    const slug = slugify(r.path.split("/").filter(Boolean).pop() ?? "index");
    const hero = r.heroImage ? await mirrorImage(r.heroImage) : undefined;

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
          ? { market: r.market ?? "commercial" }
          : {};

    // upsert by slug within the collection
    const col = colMap[r.collection];
    const existing = await adminDb.collection(col).where("slug", "==", slug).limit(1).get();
    if (existing.docs.length) {
      await adminDb.collection(col).doc(existing.docs[0].id).update(base);
      console.log(`  ↻ updated ${r.collection}/${slug}`);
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
