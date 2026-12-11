/**
 * Minimal .xlsx reader built on jszip — no external spreadsheet dependency.
 * Handles the subset the platform needs: sheet enumeration, sharedStrings,
 * inline strings, numbers, and Excel serial dates.
 */
import JSZip from "jszip";

export type SheetRows = string[][];

const dec = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#\d+;/g, " ")
    .replace(/<[^>]+>/g, "");

/** Excel serial → "YYYY-MM-DD" (or the raw value if it isn't a serial). */
export const excelDate = (n: string): string => {
  if (!/^\d+(\.\d+)?$/.test(n)) return n;
  const d = new Date(Date.UTC(1899, 11, 30) + Number(n) * 86400000);
  return Number.isFinite(+d) ? d.toISOString().slice(0, 10) : n;
};

const colOf = (s: string): number => {
  let n = 0;
  for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
};

export interface Workbook {
  /** sheet name → rows */
  sheets: Map<string, SheetRows>;
}

export async function parseXlsx(bytes: ArrayBuffer | Buffer | Uint8Array): Promise<Workbook> {
  const zip = await JSZip.loadAsync(bytes as ArrayBuffer);

  // shared strings
  let shared: string[] = [];
  const ssEntry = zip.files["xl/sharedStrings.xml"];
  if (ssEntry) {
    const xml = await ssEntry.async("text");
    shared = [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
      dec(m[1]).replace(/\s+/g, " ").trim(),
    );
  }

  // sheet name → rId, then rId → worksheet file
  const wbXml = await zip.files["xl/workbook.xml"].async("text");
  const relsXml = await zip.files["xl/_rels/workbook.xml.rels"].async("text");
  const relMap = new Map(
    [...relsXml.matchAll(/Id="(rId\d+)"[^>]*Target="(worksheets\/[^"]+)"/g)].map((m) => [
      m[1],
      m[2],
    ]),
  );

  const sheets = new Map<string, SheetRows>();
  for (const m of wbXml.matchAll(/<sheet[^>]*name="([^"]+)"[^>]*r:id="(rId\d+)"/g)) {
    const target = relMap.get(m[2]);
    const entry = target ? zip.files[`xl/${target}`] : undefined;
    if (!entry) continue;
    const xml = await entry.async("text");
    sheets.set(m[1], parseSheetXml(xml, shared));
  }
  return { sheets };
}

function parseSheetXml(xml: string, shared: string[]): SheetRows {
  return [...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) => {
    const out: string[] = [];
    for (const m of r[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = m[1];
      const inner = m[2];
      const rm = attrs.match(/r="([A-Z]+)\d+"/);
      if (!rm) continue;
      const tm = attrs.match(/t="(\w+)"/);
      const v = inner.match(/<v>([^<]*)<\/v>/);
      const is = inner.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/);
      let val = "";
      if (tm && tm[1] === "s" && v) val = shared[+v[1]] ?? "";
      else if (is) val = dec(is[1]).trim();
      else if (v) val = v[1].trim();
      out[colOf(rm[1])] = val;
    }
    return out;
  });
}
