import { z } from "zod";

export const COMPANY_NAME = "Adams Electric Company";
export const COMPANY_WEBSITE = "https://adams-electric.com";
export const BC_SHEET = "BC";
export const MAX_PHOTO_BYTES = 200 * 1024;

/** Fields HR owns. They come from the BC tab and are overwritten on every sync. */
export type CompanyFields = {
  firstName: string;
  lastName: string;
  title: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  cell: string;
  email: string;
  /** Date the printed cards were ordered, YYYY-MM-DD, when the sheet has one. */
  ordered: string;
};

/** Fields the employee owns. A sync never touches them. */
export type PersonalFields = {
  photo?: string;
  linkedIn?: string;
  bio?: string;
  links?: { label: string; url: string }[];
};

export type BusinessCard = CompanyFields &
  PersonalFields & {
    /** Public URL segment and document id. */
    id: string;
    status: "active" | "inactive";
    teamMemberId?: string;
    sourceRow: number;
    rowHash: string;
    views: number;
    saves: number;
    leads: number;
    createdAtMs: number;
    updatedAtMs: number;
  };

/** What an anonymous visitor may see: no counters, no sync bookkeeping. */
export type PublicCard = Omit<CompanyFields, "ordered"> & PersonalFields & { id: string; company: string };

export function toPublicCard(card: BusinessCard): PublicCard {
  const { id, firstName, lastName, title, address, city, state, zip, cell, email, photo, linkedIn, bio, links } = card;
  return { id, company: COMPANY_NAME, firstName, lastName, title, address, city, state, zip, cell, email, photo, linkedIn, bio, links };
}

// ----- reading the BC tab ------------------------------------------------------

const HEADERS: Record<string, keyof CompanyFields> = {
  last: "lastName",
  lastname: "lastName",
  first: "firstName",
  firstname: "firstName",
  title: "title",
  address: "address",
  city: "city",
  state: "state",
  zip: "zip",
  cellphone: "cell",
  cell: "cell",
  phone: "cell",
  email: "email",
  ordered: "ordered",
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

/** Excel serial date to YYYY-MM-DD; anything else is passed through trimmed. */
function sheetDate(value: string): string {
  if (!/^\d{4,6}(\.\d+)?$/.test(value)) return value;
  const d = new Date(Date.UTC(1899, 11, 30) + Number(value) * 86_400_000);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : value;
}

/** Ten-digit US numbers become 919-555-0100; anything else is left as typed. */
export function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return digits.length === 10 ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}` : raw.trim();
}

/**
 * Change detector for a sheet row (FNV-1a, two passes). Not a security hash:
 * it only has to differ when a cell changes, and it keeps this module free of
 * Node-only imports so the browser can use the same rules.
 */
function rowDigest(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(text.length - 1 - i), 0x811c9dc5);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

export type ParsedRow = CompanyFields & { sourceRow: number; rowHash: string };
export type SkippedRow = { row: number; reason: string };

/**
 * Rows are keyed off header names, never positions, so HR can reorder or add
 * columns. A row needs a first name, last name and a valid email to make a card.
 */
export function parseBcRows(rows: string[][]): { cards: ParsedRow[]; skipped: SkippedRow[] } {
  const headerIdx = rows.findIndex((r) => {
    const names = r.map(norm);
    return names.includes("last") && names.includes("first") && names.includes("email");
  });
  if (headerIdx < 0) throw new Error(`The ${BC_SHEET} tab has no header row with Last, First and Email`);
  const columns = rows[headerIdx].map((h) => HEADERS[norm(h)]);

  const byEmail = new Map<string, ParsedRow>();
  const skipped: SkippedRow[] = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const cells = rows[i] ?? [];
    if (!cells.some((c) => String(c ?? "").trim())) continue;
    const row = i + 1;
    const f: CompanyFields = { firstName: "", lastName: "", title: "", address: "", city: "", state: "", zip: "", cell: "", email: "", ordered: "" };
    columns.forEach((key, col) => {
      if (key) f[key] = String(cells[col] ?? "").replace(/\s+/g, " ").trim();
    });
    f.email = f.email.toLowerCase();
    f.cell = formatPhone(f.cell);
    f.ordered = sheetDate(f.ordered);
    if (!f.firstName || !f.lastName) {
      skipped.push({ row, reason: "missing first or last name" });
    } else if (!z.email().safeParse(f.email).success) {
      skipped.push({ row, reason: "missing or invalid email" });
    } else {
      // Orders are appended, so a later row for the same person is the newer card (a new title, a new office).
      const earlier = byEmail.get(f.email);
      if (earlier) skipped.push({ row: earlier.sourceRow, reason: "superseded by a later order for the same email" });
      byEmail.set(f.email, { ...f, sourceRow: row, rowHash: rowDigest(JSON.stringify(f)) });
    }
  }
  skipped.sort((a, b) => a.row - b.row);
  return { cards: [...byEmail.values()], skipped };
}

// ----- public addresses --------------------------------------------------------

export function slugify(firstName: string, lastName: string): string {
  const slug = `${firstName} ${lastName}`
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "card";
}

/** First free slug: jane-doe, then jane-doe-2, jane-doe-3. */
export function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

export const slugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(70);

// ----- vCard -------------------------------------------------------------------

const vEsc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/[,;]/g, (c) => "\\" + c);

/** RFC 2426 folding: lines over 75 octets continue on the next line after a space. */
function fold(line: string): string {
  if (line.length <= 75) return line;
  const parts = [line.slice(0, 75)];
  for (let i = 75; i < line.length; i += 74) parts.push(" " + line.slice(i, i + 74));
  return parts.join("\r\n");
}

/** vCard 3.0, which iOS, Android and Outlook all import, including the photo. */
export function buildVCard(card: PublicCard, cardUrl: string): string {
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${vEsc(card.lastName)};${vEsc(card.firstName)};;;`,
    `FN:${vEsc(`${card.firstName} ${card.lastName}`)}`,
    `ORG:${vEsc(card.company)}`,
  ];
  if (card.title) lines.push(`TITLE:${vEsc(card.title)}`);
  if (card.cell) lines.push(`TEL;TYPE=CELL,VOICE:${vEsc(card.cell)}`);
  lines.push(`EMAIL;TYPE=INTERNET,WORK:${vEsc(card.email)}`);
  if (card.address || card.city) {
    lines.push(`ADR;TYPE=WORK:;;${[card.address, card.city, card.state, card.zip, "USA"].map(vEsc).join(";")}`);
  }
  lines.push(`URL:${vEsc(cardUrl)}`);
  if (card.linkedIn) lines.push(`X-SOCIALPROFILE;TYPE=linkedin:${vEsc(card.linkedIn)}`);
  if (card.bio) lines.push(`NOTE:${vEsc(card.bio)}`);
  const photo = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(card.photo || "");
  if (photo) lines.push(`PHOTO;ENCODING=b;TYPE=JPEG:${photo[1]}`);
  lines.push("END:VCARD");
  return lines.map(fold).join("\r\n") + "\r\n";
}

// ----- what an employee may change ---------------------------------------------

const httpsUrl = z.string().trim().max(300).regex(/^https:\/\/[^\s<>"']+$/i, "Use a full https:// address");

export const personalSchema = z.strictObject({
  photo: z
    .string()
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/)
    .max(Math.ceil((MAX_PHOTO_BYTES * 4) / 3) + 64)
    .or(z.literal(""))
    .optional(),
  linkedIn: httpsUrl.regex(/^https:\/\/([a-z]+\.)?linkedin\.com\//i, "Use your LinkedIn profile address").or(z.literal("")).optional(),
  bio: z.string().trim().max(300).optional(),
  links: z.array(z.strictObject({ label: z.string().trim().min(1).max(30), url: httpsUrl })).max(4).optional(),
});

// ----- what a visitor may send back --------------------------------------------

export const leadSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    email: z.email().max(200).or(z.literal("")).default(""),
    phone: z.string().trim().max(40).regex(/^[\d\s().+-]*$/).default(""),
    company: z.string().trim().max(100).default(""),
    note: z.string().trim().max(500).default(""),
    /** Hidden field. People leave it empty; form-filling bots do not. */
    website: z.string().max(200).default(""),
  })
  .refine((v) => v.email !== "" || v.phone.replace(/\D/g, "").length >= 7, "Add an email or a phone number");

export type Lead = {
  id: string;
  cardId: string;
  ownerEmail: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  note: string;
  createdAtMs: number;
};

const csvCell = (value: string) => {
  // A leading =, +, - or @ would run as a formula when the file is opened in Excel.
  const safe = /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function leadsToCsv(leads: Lead[]): string {
  const rows = leads.map((l) =>
    [l.name, l.email, l.phone, l.company, l.note, new Date(l.createdAtMs).toISOString().slice(0, 10)].map(csvCell).join(","),
  );
  return ["Name,Email,Phone,Company,Note,Date", ...rows].join("\r\n") + "\r\n";
}
