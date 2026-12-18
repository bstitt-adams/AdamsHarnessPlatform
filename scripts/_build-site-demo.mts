/**
 * Offline demo site generator — rebuilds the scraped adams-electric.com
 * content (scripts/site-import/*.json) as a fully self-contained static site
 * styled in the Brasfield & Gorrie design language.
 *
 * Output: <outDir>/ (html + assets/css + assets/js + assets/img) — no
 * platform dependencies, works over file://.
 *
 * Usage: npx tsx scripts/_build-site-demo.mts [outDir]
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join, basename } from "node:path";

const OUT = process.argv[2] ?? "site-demo";
const SRC = "scripts/site-import";
const BASE = "https://adams-electric.com";
const IMG_CONCURRENCY = 8;

interface Doc {
  url: string; path: string; collection: "pages" | "projects" | "jobs" | "announcements";
  pageType?: string; market?: string; title: string; summary?: string; bodyMd: string;
  heroImage?: string; gallery?: string[]; facts?: { sqft?: string; value?: string; year?: string; gc?: string };
  location?: string; date?: string; images: string[];
}

const docs = readdirSync(SRC).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(SRC, f), "utf8")) as Doc);
const pages = docs.filter((d) => d.collection === "pages");
const projects = docs.filter((d) => d.collection === "projects");
const announcements = docs.filter((d) => d.collection === "announcements");

const slugOf = (d: Doc) => d.path.split("/").filter(Boolean).pop() ?? "index";
const esc = (s: string | undefined) => (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ── image mirroring ───────────────────────────────────────────────────
// Prefer Drupal's styled derivatives (styles/big|normal ≈ 100–400KB) over
// full-res originals (up to 15MB) — look up a styled variant by basename.
const styledByBase = new Map<string, string>();
for (const d of docs) {
  for (const u of [d.heroImage, ...(d.gallery ?? []), ...(d.images ?? [])].filter(Boolean) as string[]) {
    if (!u.includes("/styles/")) continue;
    const b = decodeURIComponent(basename(u.split("?")[0]));
    const prev = styledByBase.get(b);
    if (!prev || (u.includes("/styles/big/") && !prev.includes("/styles/big/"))) styledByBase.set(b, u);
  }
}
// Originals under /sites/default/files/ are multi-MB; Drupal serves the
// styles/normal (~300px) derivative WITHOUT an itok token — big/medium 403.
const preferStyled = (u: string): string => {
  if (u.includes("/styles/")) return u;
  const m = u.match(/^(https?:\/\/adams-electric\.com)?\/sites\/default\/files\/(.+)$/i);
  if (m) return `${BASE}/sites/default/files/styles/normal/public/${m[2]}`;
  return styledByBase.get(decodeURIComponent(basename(u.split("?")[0]))) ?? u;
};
const imgMap = new Map<string, string>();
const normImg = (u: string) => (u.startsWith("http") ? u : BASE + u);
for (const d of docs) {
  const urls = [
    ...[d.heroImage, ...(d.gallery ?? []), ...(d.images ?? [])].filter(Boolean) as string[],
    ...[...(d.bodyMd ?? "").matchAll(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)].map((m) => m[1]),
  ];
  for (const u of urls) imgMap.set(preferStyled(u), `assets/img/${encodeURIComponent(decodeURIComponent(basename(u.split("?")[0])))}`);
}
const imgUrl = (u: string | undefined, rel: string) => {
  if (!u) return "";
  const local = imgMap.get(u) ?? imgMap.get(normImg(u)) ?? imgMap.get(preferStyled(u));
  if (local) return rel + local;
  return u.startsWith("http") ? u : BASE + u;
};

async function downloadImages() {
  mkdirSync(join(OUT, "assets/img"), { recursive: true });
  const keys = [...imgMap.keys()];
  let done = 0, failed = 0;
  const worker = async () => {
    while (keys.length) {
      const src = keys.shift()!;
      const rel = imgMap.get(src)!;
      const dest = join(OUT, rel);
      if (existsSync(dest)) { done++; continue; }
      try {
        const res = await fetch(normImg(src), { signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error(String(res.status));
        writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
      } catch { failed++; imgMap.delete(src); }
      done++;
      if (done % 40 === 0) console.log(`  imgs ${done}/${imgMap.size + done - failed}`);
    }
  };
  await Promise.all(Array.from({ length: IMG_CONCURRENCY }, worker));
  console.log(`  images: ${done - failed} mirrored, ${failed} failed (kept remote)`);
}

// ── markdown → html (small, matches our scraped shapes) ───────────────
function mdToHtml(md: string, rel: string): string {
  const lines = md.split("\n");
  const out: string[] = [];
  let inList = false;
  const linkRe = /\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g;
  const imgRe = /!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g;
  const inline = (t: string) =>
    t.replace(imgRe, (_m, alt, src) => `<img src="${imgUrl(src, rel)}" alt="${esc(alt)}" loading="lazy">`)
     .replace(linkRe, (_m, txt, href) => `<a href="${relLink(href, rel)}">${esc(txt)}</a>`)
     .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
     .replace(/\*([^*]+)\*/g, "<em>$1</em>");
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { if (inList) { out.push("</ul>"); inList = false; } continue; }
    const h = line.match(/^(#{1,6})\s+(.*)/);
    if (h) { if (inList) { out.push("</ul>"); inList = false; } const lvl = Math.min(h[1].length + 1, 6); out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`); continue; }
    if (/^-\s+/.test(line)) { if (!inList) { out.push("<ul>"); inList = true; } out.push(`<li>${inline(line.replace(/^-\s+/, ""))}</li>`); continue; }
    if (/^!\[/.test(line)) { out.push(`<figure>${inline(line)}</figure>`); continue; }
    if (inList) { out.push("</ul>"); inList = false; }
    out.push(`<p>${inline(line)}</p>`);
  }
  if (inList) out.push("</ul>");
  return out.join("\n");
}

// ── internal link rewriting ───────────────────────────────────────────
const pagePaths = new Map(pages.map((d) => [d.path, `pages/${slugOf(d)}.html`]));
const projPaths = new Map(projects.map((d) => [d.path, `projects/${slugOf(d)}.html`]));
const annPaths = new Map(announcements.map((d) => [d.path, `announcements/${slugOf(d)}.html`]));
const PATH_MAP: Record<string, string> = {
  "/": "index.html", "/our-company": "pages/our-company.html", "/services": "pages/services.html",
  "/markets": "pages/markets.html", "/project-portfolio": "projects/index.html", "/projects-map": "projects/index.html",
  "/technology": "pages/technology.html", "/safety": "pages/safety.html", "/careers": "pages/careers.html",
  "/contact": "pages/contact-adams-electric.html", "/our-company/announcements": "announcements/index.html",
  "/awards": "pages/awards.html", "/internship-program": "pages/internship-program.html",
  "/adams-electric-apprenticeship-program": "pages/adams-electric-apprenticeship-program.html",
  "/integrated-project-delivery": "pages/integrated-project-delivery.html",
  "/employees/announcements": "announcements/index.html",
};
function relLink(href: string, rel: string): string {
  if (/^https?:/i.test(href)) return href;
  if (href.startsWith("#") || href.startsWith("tel:") || href.startsWith("mailto:")) return href;
  const clean = href.split("?")[0].replace(/\/$/, "") || "/";
  const target = PATH_MAP[clean] ?? pagePaths.get(clean) ?? projPaths.get(clean) ?? annPaths.get(clean)
    ?? (/^\/project-portfolio\/[^/]+\/[^/]+$/.test(clean) ? `projects/${clean.split("/").pop()}.html` : undefined)
    ?? (/^\/project-portfolio\/[^/]+$/.test(clean) ? `projects/index.html#${clean.split("/").pop()}` : undefined);
  // unmapped internal paths ( /node/N, /user, /system/files … ) → live site
  return target ? rel + target : BASE + clean;
}

// ── chrome ────────────────────────────────────────────────────────────
const NAV: [string, string][] = [
  ["Company", "pages/our-company.html"], ["Services", "pages/services.html"], ["Markets", "pages/markets.html"],
  ["Portfolio", "projects/index.html"], ["Technology", "pages/technology.html"], ["Safety", "pages/safety.html"],
  ["Careers", "pages/careers.html"], ["Announcements", "announcements/index.html"],
];

function chrome(rel: string, title: string, body: string, opts: { desc?: string } = {}): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | Adams Electric</title>
<meta name="description" content="${esc(opts.desc ?? "Southeast US electrical construction services since 1928.")}">
<link rel="stylesheet" href="${rel}assets/site.css">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' fill='%23d62300'/><text x='16' y='22' font-size='16' font-family='Arial' font-weight='900' fill='white' text-anchor='middle'>A</text></svg>">
</head>
<body>
<header class="site-header" id="siteHeader">
  <a class="brand" href="${rel}index.html"><span class="brand-mark">A</span><span class="brand-name">ADAMS <em>ELECTRIC</em></span></a>
  <button class="nav-toggle" onclick="document.body.classList.toggle('nav-open')" aria-label="Menu"><span></span><span></span><span></span></button>
  <nav class="site-nav">${NAV.map(([l, h]) => `<a href="${rel}${h}">${l}</a>`).join("")}<a class="nav-cta" href="${rel}pages/contact-adams-electric.html">Contact</a></nav>
</header>
<main>${body}</main>
<footer class="site-footer">
  <div class="footer-inner">
    <div class="footer-brand"><span class="brand-mark">A</span><div><strong>ADAMS ELECTRIC</strong><p>Southeast US electrical construction services since 1928.</p></div></div>
    <div class="footer-col"><h4>Navigate</h4>${NAV.map(([l, h]) => `<a href="${rel}${h}">${l}</a>`).join("")}</div>
    <div class="footer-col"><h4>Contact</h4><p>Adams Electric Company<br>Greensboro, NC<br><a href="tel:3363496283">336-349-6283</a></p></div>
  </div>
  <div class="footer-bar"><span>© ${new Date().getFullYear()} Adams Electric Company</span><span>Redesign demo — unofficial</span></div>
</footer>
<script src="${rel}assets/site.js"></script>
</body>
</html>`;
}

const eyebrow = (t: string) => `<p class="eyebrow">${esc(t)}</p>`;
const projectCard = (p: Doc, rel: string) => {
  const img = imgUrl(p.heroImage ?? p.images?.[0], rel);
  return `<a class="card" href="${rel}projects/${slugOf(p)}.html">
  ${img ? `<div class="card-img"><img src="${img}" alt="${esc(p.title)}" loading="lazy"></div>` : `<div class="card-img card-img-empty"></div>`}
  <div class="card-body"><span class="card-tag">${esc(p.market ?? "project")}</span><h3>${esc(p.title)}</h3>${p.location ? `<p class="card-loc">${esc(p.location)}</p>` : ""}<span class="card-arrow">→</span></div></a>`;
};

// ── templates ─────────────────────────────────────────────────────────
function heroHtml(title: string, kicker: string, img?: string, rel = ""): string {
  return `<section class="hero hero-page">
  ${img ? `<div class="hero-media"><img src="${img}" alt=""></div>` : ""}
  <div class="hero-content">${kicker ? eyebrow(kicker) : ""}<h1>${esc(title)}</h1></div></section>`;
}

function buildIndex() {
  const rel = "";
  const heroImgs = projects.filter((p) => imgMap.has(p.heroImage ?? "")).slice(0, 6);
  const slides = heroImgs.map((p, i) => `<div class="slide${i === 0 ? " active" : ""}" style="background-image:url('${imgUrl(p.heroImage, rel)}')"><a href="${rel}projects/${slugOf(p)}.html" class="slide-cap"><span>${esc(p.title)}</span> ${esc(p.location ?? "")}</a></div>`).join("");
  const marketDocs = pages.filter((p) => p.pageType === "market");
  const svcDocs = pages.filter((p) => p.pageType === "service" && p.path !== "/services");
  const featured = projects.filter((p) => (p.bodyMd?.length ?? 0) > 100).slice(0, 6);
  return chrome(rel, "Southeast US Electrical Construction Services", `
<section class="hero hero-home">
  <div class="hero-slides">${slides}</div>
  <div class="hero-content">${eyebrow("Electrical Construction · Since 1928")}
    <h1>We build the power<br>behind the Southeast.</h1>
    <div class="hero-actions"><a class="btn" href="${rel}projects/index.html">View Our Work</a><a class="btn btn-ghost" href="${rel}pages/our-company.html">Our Company</a></div>
  </div>
  <div class="hero-dots">${heroImgs.map((_, i) => `<button data-slide="${i}"${i === 0 ? ' class="on"' : ""}></button>`).join("")}</div>
</section>
<section class="band band-dark stats">
  <div class="stat"><b>1928</b><span>Founded</span></div>
  <div class="stat"><b>${projects.length}</b><span>Featured projects</span></div>
  <div class="stat"><b>.66</b><span>2023 EMR</span></div>
  <div class="stat"><b>7</b><span>Markets served</span></div>
</section>
<section class="section"><div class="section-head">${eyebrow("What we do")}<h2>Full-service electrical construction.</h2><p>Preconstruction, design-build, BIM/VDC, prefabrication and maintenance — self-performed by Adams craftspeople.</p></div>
  <div class="card-grid">${svcDocs.slice(0, 6).map((s) => `<a class="tile" href="${rel}pages/${slugOf(s)}.html"><h3>${esc(s.title)}</h3><span class="card-arrow">→</span></a>`).join("")}</div>
</section>
<section class="section section-tint"><div class="section-head">${eyebrow("Markets")}<h2>Where we work.</h2></div>
  <div class="market-grid">${marketDocs.map((m) => `<a class="market-tile" href="${rel}projects/index.html#${m.market}"><h3>${esc(m.title)}</h3><span class="card-arrow">→</span></a>`).join("")}</div>
</section>
<section class="section"><div class="section-head">${eyebrow("Project portfolio")}<h2>Selected work.</h2></div>
  <div class="card-grid cards-3">${featured.map((p) => projectCard(p, rel)).join("")}</div>
  <p style="margin-top:2rem"><a class="btn btn-outline" href="${rel}projects/index.html">All ${projects.length} projects</a></p>
</section>
<section class="section section-tint"><div class="section-head">${eyebrow("Announcements")}<h2>Latest.</h2></div>
  <ul class="news-list">${announcements.slice(0, 5).map((a) => `<li><a href="${rel}announcements/${slugOf(a)}.html"><span>${esc(a.title)}</span><span class="card-arrow">→</span></a></li>`).join("")}</ul>
</section>`, { desc: "Adams Electric — electrical construction services across the Southeast since 1928." });
}

function buildPage(d: Doc): string {
  const rel = "../";
  const heroImg = imgUrl(d.heroImage, rel) || undefined;
  return chrome(rel, d.title, `
${heroHtml(d.title, d.pageType === "market" ? "Markets" : d.pageType === "service" ? "Services" : d.pageType === "safety" ? "Safety" : d.pageType === "technology" ? "Technology" : "Our Company", heroImg)}
<article class="prose">${mdToHtml(d.bodyMd ?? "", rel)}</article>`, { desc: d.summary });
}

function buildProject(d: Doc): string {
  const rel = "../";
  const facts = d.facts ?? {};
  const gallery = (d.gallery ?? []).map((g) => imgUrl(g, rel)).filter(Boolean);
  return chrome(rel, d.title, `
${heroHtml(d.title, `Project Portfolio · ${d.market ?? ""}`, imgUrl(d.heroImage, rel) || undefined)}
<section class="facts-bar">
  ${d.location ? `<div class="fact"><span>Location</span><b>${esc(d.location)}</b></div>` : ""}
  ${facts.sqft ? `<div class="fact"><span>Size</span><b>${esc(facts.sqft)}</b></div>` : ""}
  ${facts.gc ? `<div class="fact"><span>General Contractor</span><b>${esc(facts.gc)}</b></div>` : ""}
  ${facts.year ? `<div class="fact"><span>Completed</span><b>${esc(facts.year)}</b></div>` : ""}
  ${facts.value ? `<div class="fact"><span>Value</span><b>${esc(facts.value)}</b></div>` : ""}
</section>
<article class="prose">${mdToHtml(d.bodyMd ?? "", rel)}</article>
${gallery.length ? `<section class="section"><div class="gallery">${gallery.map((g) => `<img src="${g}" loading="lazy" alt="${esc(d.title)}">`).join("")}</div></section>` : ""}
<p class="back-link"><a href="${rel}projects/index.html">← Back to all projects</a></p>`, { desc: d.summary });
}

function buildProjectsIndex(): string {
  const rel = "../";
  const markets = [...new Set(projects.map((p) => p.market).filter(Boolean))] as string[];
  return chrome(rel, "Project Portfolio", `
${heroHtml("Project Portfolio", "Our work")}
<section class="section">
  <div class="filter-bar"><button class="chip on" data-market="all">All</button>${markets.map((m) => `<button class="chip" data-market="${m}">${m.replace(/-/g, " ")}</button>`).join("")}</div>
  <div class="card-grid cards-3" id="projGrid">${projects.map((p) => projectCard(p, rel).replace('class="card"', `class="card" data-market="${p.market ?? ""}"`)).join("")}</div>
</section>`);
}

function buildAnnouncement(d: Doc): string {
  return chrome("../", d.title, `
${heroHtml(d.title, "Announcements")}
<article class="prose">${d.date ? `<p class="eyebrow">${esc(d.date)}</p>` : ""}${mdToHtml(d.bodyMd ?? "", "../")}</article>
<p class="back-link"><a href="../announcements/index.html">← All announcements</a></p>`);
}

function buildAnnouncementsIndex(): string {
  return chrome("../", "Announcements", `
${heroHtml("Announcements", "News")}
<section class="section"><ul class="news-list news-list-big">${announcements.map((a) => `<li><a href="../announcements/${slugOf(a)}.html"><span>${esc(a.title)}</span>${a.date ? `<small>${esc(a.date)}</small>` : ""}<span class="card-arrow">→</span></a></li>`).join("")}</ul></section>`);
}

// ── write everything ──────────────────────────────────────────────────
async function build() {
  mkdirSync(join(OUT, "pages"), { recursive: true });
  mkdirSync(join(OUT, "projects"), { recursive: true });
  mkdirSync(join(OUT, "announcements"), { recursive: true });
  mkdirSync(join(OUT, "assets"), { recursive: true });

  console.log(`Generating: ${docs.length} docs (${pages.length} pages / ${projects.length} projects / ${announcements.length} announcements)`);
  console.log("Mirroring images…");
  await downloadImages();

  writeFileSync(join(OUT, "index.html"), buildIndex());
  for (const p of pages) writeFileSync(join(OUT, "pages", `${slugOf(p)}.html`), buildPage(p));
  for (const p of projects) writeFileSync(join(OUT, "projects", `${slugOf(p)}.html`), buildProject(p));
  writeFileSync(join(OUT, "projects", "index.html"), buildProjectsIndex());
  for (const a of announcements) writeFileSync(join(OUT, "announcements", `${slugOf(a)}.html`), buildAnnouncement(a));
  writeFileSync(join(OUT, "announcements", "index.html"), buildAnnouncementsIndex());

  writeFileSync(join(OUT, "assets", "site.css"), CSS);
  writeFileSync(join(OUT, "assets", "site.js"), JS);
  writeFileSync(join(OUT, "README.txt"), "Adams Electric — offline demo site (Brasfield & Gorrie-inspired redesign)\n\nOpen index.html in a browser. Fully self-contained; no server needed.\nContent scraped from adams-electric.com; images mirrored locally.\n");
  console.log(`Done → ${OUT}/`);
}

const CSS = `:root{--primary:#d62300;--primary-dark:#a81c00;--ink:#161616;--grey:#5a5a5a;--line:#e6e2dc;--tint:#f5f3ef;--dark:#131313}
*{margin:0;padding:0;box-sizing:border-box}
html{scroll-behavior:smooth}
body{font-family:-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:var(--ink);line-height:1.6;background:#fff}
img{max-width:100%;display:block}
a{color:inherit}
h1,h2,h3{line-height:1.08;font-weight:800;letter-spacing:-.02em;text-transform:uppercase}
.eyebrow{font-size:.78rem;font-weight:700;letter-spacing:.22em;text-transform:uppercase;color:var(--primary);margin-bottom:.8rem}
.btn{display:inline-block;background:var(--primary);color:#fff;font-weight:700;text-transform:uppercase;font-size:.82rem;letter-spacing:.12em;padding:1rem 1.9rem;text-decoration:none;transition:background .2s}
.btn:hover{background:var(--primary-dark)}
.btn-ghost{background:transparent;border:1px solid rgba(255,255,255,.6)}
.btn-ghost:hover{background:rgba(255,255,255,.15)}
.btn-outline{border:1px solid var(--ink);background:transparent;color:var(--ink)}
.btn-outline:hover{background:var(--ink);color:#fff}
.site-header{position:sticky;top:0;z-index:50;display:flex;align-items:center;justify-content:space-between;padding:0 2rem;height:72px;background:var(--dark);color:#fff}
.brand{display:flex;align-items:center;gap:.7rem;text-decoration:none}
.brand-mark{display:grid;place-items:center;width:36px;height:36px;background:var(--primary);color:#fff;font-weight:900;font-size:1.1rem}
.brand-name{font-weight:800;letter-spacing:.08em;font-size:1.05rem}.brand-name em{font-style:normal;color:var(--primary)}
.site-nav{display:flex;align-items:center;gap:1.6rem}
.site-nav a{font-size:.8rem;font-weight:600;letter-spacing:.08em;text-transform:uppercase;text-decoration:none;color:rgba(255,255,255,.85);transition:color .15s}
.site-nav a:hover{color:var(--primary)}
.nav-cta{border:1px solid rgba(255,255,255,.35);padding:.55rem 1.1rem}
.nav-toggle{display:none;flex-direction:column;gap:5px;background:none;border:0;cursor:pointer;padding:8px}
.nav-toggle span{width:24px;height:2px;background:#fff}
@media(max-width:900px){.site-nav{display:none;position:absolute;top:72px;left:0;right:0;flex-direction:column;background:var(--dark);padding:1.2rem 2rem;align-items:flex-start}
body.nav-open .site-nav{display:flex}.nav-toggle{display:flex}}
.hero{position:relative;min-height:52vh;display:flex;align-items:flex-end;color:#fff;overflow:hidden;background:var(--dark)}
.hero-home{min-height:88vh}
.hero-media{position:absolute;inset:0}.hero-media img{width:100%;height:100%;object-fit:cover;opacity:.55}
.hero-media::after,.slide::after{content:"";position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.75),rgba(0,0,0,.15))}
.hero-content{position:relative;z-index:2;padding:4rem clamp(1.5rem,6vw,5rem) 3.4rem;max-width:1100px}
.hero h1{font-size:clamp(2.2rem,5.4vw,4.4rem)}
.hero-actions{display:flex;gap:1rem;margin-top:1.8rem;flex-wrap:wrap}
.hero-slides{position:absolute;inset:0}
.slide{position:absolute;inset:0;background-size:cover;background-position:center;opacity:0;transition:opacity 1.1s}
.slide.active{opacity:1}
.slide-cap{position:absolute;right:2rem;bottom:2rem;z-index:3;color:rgba(255,255,255,.85);font-size:.8rem;text-decoration:none;background:rgba(0,0,0,.45);padding:.5rem .9rem}
.slide-cap span{font-weight:700;text-transform:uppercase;letter-spacing:.08em}
.hero-dots{position:absolute;left:clamp(1.5rem,6vw,5rem);bottom:1.2rem;z-index:3;display:flex;gap:.5rem}
.hero-dots button{width:34px;height:3px;border:0;background:rgba(255,255,255,.3);cursor:pointer}
.hero-dots button.on{background:var(--primary)}
.band{padding:3rem clamp(1.5rem,6vw,5rem)}
.band-dark{background:var(--dark);color:#fff}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:2rem;border-top:3px solid var(--primary)}
.stat b{display:block;font-size:clamp(2rem,4vw,3.2rem);font-weight:800;letter-spacing:-.02em}
.stat span{font-size:.8rem;text-transform:uppercase;letter-spacing:.15em;color:rgba(255,255,255,.6)}
.section{padding:4.5rem clamp(1.5rem,6vw,5rem)}
.section-tint{background:var(--tint)}
.section-head{max-width:760px;margin-bottom:2.6rem}
.section-head h2{font-size:clamp(1.8rem,3.6vw,2.9rem)}
.section-head p{margin-top:1rem;color:var(--grey);font-size:1.05rem}
.card-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:1.6rem}
.cards-3{grid-template-columns:repeat(auto-fill,minmax(320px,1fr))}
.card{position:relative;display:block;text-decoration:none;background:#fff;border-top:3px solid transparent;transition:border-color .2s,transform .2s}
.card:hover{border-top-color:var(--primary);transform:translateY(-3px)}
.card-img{aspect-ratio:3/2;overflow:hidden;background:#222}
.card-img img{width:100%;height:100%;object-fit:cover;transition:transform .5s}
.card:hover .card-img img{transform:scale(1.05)}
.card-img-empty{background:linear-gradient(135deg,#2b2b2b,#1a1a1a)}
.card-body{padding:1.2rem .2rem;position:relative}
.card-tag{font-size:.7rem;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:var(--primary)}
.card-body h3{font-size:1.05rem;margin-top:.4rem}
.card-loc{font-size:.85rem;color:var(--grey);margin-top:.2rem}
.card-arrow{position:absolute;right:.2rem;bottom:1.2rem;font-size:1.2rem;color:var(--primary);opacity:0;transform:translateX(-8px);transition:.2s}
.card:hover .card-arrow,.tile:hover .card-arrow,.market-tile:hover .card-arrow,.news-list a:hover .card-arrow{opacity:1;transform:translateX(0)}
.tile,.market-tile{display:flex;align-items:center;justify-content:space-between;padding:1.4rem 1.2rem;background:#fff;border:1px solid var(--line);border-top:3px solid transparent;text-decoration:none;transition:.2s}
.tile:hover,.market-tile:hover{border-top-color:var(--primary);transform:translateY(-3px)}
.tile h3,.market-tile h3{font-size:1rem}
.market-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:1rem}
.market-tile{background:var(--dark);color:#fff;border-color:#2a2a2a}
.news-list{list-style:none;max-width:900px}
.news-list li{border-bottom:1px solid var(--line)}
.news-list a{display:flex;align-items:center;gap:1rem;padding:1.1rem 0;text-decoration:none;font-weight:600}
.news-list a small{color:var(--grey);font-weight:400}
.news-list a .card-arrow{position:static;margin-left:auto;opacity:0}
.facts-bar{display:flex;flex-wrap:wrap;gap:2.4rem;padding:1.8rem clamp(1.5rem,6vw,5rem);background:var(--dark);color:#fff}
.fact span{display:block;font-size:.72rem;text-transform:uppercase;letter-spacing:.16em;color:rgba(255,255,255,.55)}
.fact b{font-size:1.05rem}
.prose{max-width:780px;margin:0 auto;padding:3.5rem clamp(1.5rem,6vw,5rem);font-size:1.02rem;color:#2c2c2c}
.prose h2,.prose h3,.prose h4,.prose h5,.prose h6{margin:2.2rem 0 .9rem}
.prose h2{font-size:1.9rem}.prose h3{font-size:1.5rem}.prose h4,.prose h5,.prose h6{font-size:1.1rem}
.prose p{margin:0 0 1.1rem}
.prose ul{margin:0 0 1.2rem 1.4rem}
.prose li{margin:.3rem 0}
.prose img{border-radius:2px;margin:.4rem 0}
.prose figure{margin:1.6rem 0}
.prose a{color:var(--primary);text-decoration:underline;text-underline-offset:3px}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:1rem}
.gallery img{width:100%;aspect-ratio:3/2;object-fit:cover}
.back-link{padding:0 clamp(1.5rem,6vw,5rem) 3rem}
.back-link a{color:var(--primary);font-weight:700;text-decoration:none;text-transform:uppercase;font-size:.8rem;letter-spacing:.1em}
.filter-bar{display:flex;flex-wrap:wrap;gap:.6rem;margin-bottom:2rem}
.chip{border:1px solid var(--line);background:#fff;padding:.55rem 1.2rem;font-size:.8rem;font-weight:600;text-transform:uppercase;letter-spacing:.1em;cursor:pointer;transition:.15s}
.chip.on,.chip:hover{background:var(--dark);color:#fff;border-color:var(--dark)}
.site-footer{background:var(--dark);color:#fff;margin-top:2rem}
.footer-inner{display:grid;grid-template-columns:2fr 1fr 1fr;gap:3rem;padding:3.5rem clamp(1.5rem,6vw,5rem)}
.footer-brand{display:flex;gap:1rem;align-items:flex-start}
.footer-brand strong{letter-spacing:.08em}
.footer-brand p{color:rgba(255,255,255,.6);font-size:.9rem;margin-top:.4rem}
.footer-col h4{font-size:.75rem;letter-spacing:.2em;text-transform:uppercase;color:var(--primary);margin-bottom:1rem}
.footer-col a{display:block;color:rgba(255,255,255,.8);text-decoration:none;font-size:.9rem;margin:.35rem 0}
.footer-col a:hover{color:#fff}
.footer-col p{color:rgba(255,255,255,.8);font-size:.9rem}
.footer-bar{display:flex;justify-content:space-between;padding:1.1rem clamp(1.5rem,6vw,5rem);border-top:1px solid #2a2a2a;font-size:.75rem;color:rgba(255,255,255,.45)}
@media(max-width:700px){.footer-inner{grid-template-columns:1fr}.footer-bar{flex-direction:column;gap:.4rem}}`;

const JS = `(function(){
// hero slideshow
var slides=document.querySelectorAll('.slide'),dots=document.querySelectorAll('.hero-dots button');
if(slides.length>1){var i=0;var go=function(n){slides[i].classList.remove('active');dots[i]&&dots[i].classList.remove('on');i=(n+slides.length)%slides.length;slides[i].classList.add('active');dots[i]&&dots[i].classList.add('on')};
setInterval(function(){go(i+1)},6000);
dots.forEach(function(d,k){d.addEventListener('click',function(){go(k)})})}
// project filter
var chips=document.querySelectorAll('.chip'),cards=document.querySelectorAll('#projGrid .card');
chips.forEach(function(c){c.addEventListener('click',function(){document.querySelector('.chip.on').classList.remove('on');c.classList.add('on');var m=c.dataset.market;
cards.forEach(function(card){card.style.display=(m==='all'||card.dataset.market===m)?'':'none'})})});
// #market hash deep-link
var h=location.hash.slice(1);if(h){var chip=document.querySelector('.chip[data-market="'+h+'"]');if(chip)chip.click()}
// header shrink on scroll
var hdr=document.getElementById('siteHeader');addEventListener('scroll',function(){hdr.classList.toggle('scrolled',scrollY>40)})
})();`;

await build();
process.exit(0);
