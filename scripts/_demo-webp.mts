/**
 * Convert site-demo/assets/img/* to WebP (quality 80), rewrite every HTML
 * reference to the new extension, and delete the originals that converted.
 *
 * Usage: npx tsx scripts/_demo-webp.mts [siteDir]   (default: site-demo)
 */
import { readFileSync, writeFileSync, readdirSync, unlinkSync, statSync } from "node:fs";
import { join, extname } from "node:path";

const SITE = process.argv[2] ?? "site-demo";
const IMG_DIR = join(SITE, "assets/img");
const QUALITY = 80;

const sharp = (await import("sharp")).default;

const files = readdirSync(IMG_DIR).filter((f) => /\.(jpe?g|png|gif|bmp|tiff?)$/i.test(f));
console.log(`Converting ${files.length} images in ${IMG_DIR}`);

const renamed = new Map<string, string>();
let inBytes = 0, outBytes = 0, failed = 0;

for (const f of files) {
  const src = join(IMG_DIR, f);
  const webpName = f.replace(/\.(jpe?g|png|gif|bmp|tiff?)$/i, ".webp");
  const dest = join(IMG_DIR, webpName);
  inBytes += statSync(src).size;
  try {
    await sharp(src, { animated: false }).webp({ quality: QUALITY }).toFile(dest);
    outBytes += statSync(dest).size;
    renamed.set(f, webpName);
    unlinkSync(src);
  } catch (e) {
    failed++;
    console.log(`  skip ${f}: ${e instanceof Error ? e.message : e}`);
  }
}
console.log(`converted ${renamed.size}, failed ${failed} — ${(inBytes / 1e6).toFixed(0)}MB → ${(outBytes / 1e6).toFixed(0)}MB`);

// rewrite HTML references (refs use the same %-encoded basenames as disk)
const htmlFiles: string[] = [];
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f.endsWith(".html")) htmlFiles.push(p);
  }
};
walk(SITE);
let touched = 0;
for (const hf of htmlFiles) {
  let html = readFileSync(hf, "utf8");
  let changed = false;
  for (const [oldName, newName] of renamed) {
    if (html.includes(oldName)) {
      html = html.split(oldName).join(newName);
      changed = true;
    }
  }
  if (changed) { writeFileSync(hf, html); touched++; }
}
console.log(`rewrote references in ${touched} html files`);
process.exit(0);
