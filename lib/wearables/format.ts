/**
 * Text shaping for head-worn displays. The server wraps and pages so the
 * Blade (Java) and G2 (JS) clients only ever draw the lines they are given.
 */

export const MAX_COLS = 60;
export const MAX_ROWS = 12;

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "string" ? Number.parseInt(value, 10) : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

/** Drops control characters and collapses runs of blank lines. */
export function cleanText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "  ")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Word-wraps to `cols`, hard-breaking words longer than a line. */
export function wrapText(text: string, cols: number): string[] {
  const out: string[] = [];
  for (const paragraph of cleanText(text).split("\n")) {
    let line = "";
    for (let word of paragraph.split(/ +/).filter(Boolean)) {
      while (word.length > cols) {
        if (line) {
          out.push(line);
          line = "";
        }
        out.push(word.slice(0, cols));
        word = word.slice(cols);
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= cols) line += " " + word;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

export type Page = { page: number; pages: number; lines: string[] };

/** Pages are 1-based and chronological; an omitted page means the last (newest). */
export function paginate(lines: string[], rows: number, page?: number): Page {
  const pages = Math.max(1, Math.ceil(lines.length / rows));
  const current = page === undefined ? pages : Math.min(pages, Math.max(1, page));
  return { page: current, pages, lines: lines.slice((current - 1) * rows, current * rows) };
}

export type TranscriptMessage = { source: string; text: string };

/** Speaker-prefixed transcript, one blank line between messages. */
export function transcriptLines(messages: TranscriptMessage[], cols: number): string[] {
  const out: string[] = [];
  for (const m of messages) {
    if (!m.text.trim()) continue;
    if (out.length) out.push("");
    out.push(...wrapText(`${m.source.toUpperCase()}: ${m.text}`, cols));
  }
  return out;
}
