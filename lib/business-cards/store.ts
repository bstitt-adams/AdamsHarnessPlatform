import type { NextRequest } from "next/server";
import { getDb, HttpError } from "@/lib/adams-harness/server-store";
import type { AuthenticatedActor } from "@/lib/auth/server-auth";
import { FieldValue } from "@/lib/db/admin-shim";
import { COLLECTIONS } from "@/lib/schema";
import { parseXlsx } from "@/lib/xlsx";
import {
  BC_SHEET,
  parseBcRows,
  slugify,
  uniqueSlug,
  type BusinessCard,
  type Lead,
  type PersonalFields,
  type SkippedRow,
} from "./card-rules";

const cards = () => getDb().collection(COLLECTIONS.BUSINESS_CARDS);
const leads = () => getDb().collection(COLLECTIONS.BUSINESS_CARD_LEADS);

/** Public address of the site, for links placed in QR codes, vCards and emails. */
export function publicOrigin(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || request.nextUrl.host;
  const proto = request.headers.get("x-forwarded-proto") || (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function getCard(slug: string): Promise<BusinessCard | null> {
  const snap = await cards().doc(slug).get();
  return snap.exists ? ({ id: snap.id, ...snap.data() } as BusinessCard) : null;
}

/** An inactive card is indistinguishable from one that never existed. */
export async function getActiveCard(slug: string): Promise<BusinessCard> {
  const card = await getCard(slug);
  if (!card || card.status !== "active") throw new HttpError(404, "Card not found");
  return card;
}

export async function listCards(): Promise<BusinessCard[]> {
  const snap = await cards().get();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as BusinessCard)
    .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
}

/** The signed-in employee's card, matched on the email HR put on the BC tab. */
export async function getOwnCard(actor: Pick<AuthenticatedActor, "email">): Promise<BusinessCard | null> {
  const email = actor.email.trim().toLowerCase();
  if (!email) return null;
  const snap = await cards().where("email", "==", email).limit(1).get();
  return snap.empty ? null : ({ id: snap.docs[0].id, ...snap.docs[0].data() } as BusinessCard);
}

export async function updatePersonal(slug: string, fields: PersonalFields): Promise<void> {
  await cards().doc(slug).update({ ...fields, updatedAtMs: Date.now() });
}

export async function bump(slug: string, counter: "views" | "saves" | "leads"): Promise<void> {
  try {
    await cards().doc(slug).update({ [counter]: FieldValue.increment(1) });
  } catch (error) {
    // A missed count must never fail the visitor's request.
    console.error("Business card counter failed", { counter, errorType: error instanceof Error ? error.name : "unknown" });
  }
}

// ----- sync from the BC tab ------------------------------------------------------

export type CardSyncStats = {
  rows: number;
  created: number;
  updated: number;
  unchanged: number;
  reactivated: number;
  deactivated: number;
  skipped: SkippedRow[];
};

/**
 * Makes the cards match the BC tab: a card per row, company fields overwritten
 * from the sheet, and cards whose row is gone switched off. Photos, links and
 * counters belong to the employee and are never touched.
 */
export async function syncBusinessCards(bytes: ArrayBuffer | Buffer | Uint8Array): Promise<CardSyncStats> {
  const workbook = await parseXlsx(bytes);
  const rows = [...workbook.sheets].find(([name]) => name.trim().toUpperCase() === BC_SHEET)?.[1];
  if (!rows) throw new HttpError(422, `The workbook has no ${BC_SHEET} tab`);
  const parsed = parseBcRows(rows);
  const stats: CardSyncStats = {
    rows: parsed.cards.length, created: 0, updated: 0, unchanged: 0, reactivated: 0, deactivated: 0, skipped: parsed.skipped,
  };

  const [existing, membersSnap] = await Promise.all([
    listCards(),
    getDb().collection(COLLECTIONS.TEAM_MEMBERS).get(),
  ]);
  const byEmail = new Map(existing.map((c) => [c.email, c]));
  const taken = new Set(existing.map((c) => c.id));
  const memberByEmail = new Map(
    membersSnap.docs.map((d) => [String(d.data()?.emailPrimary || "").toLowerCase(), d.id] as const),
  );

  const now = Date.now();
  for (const row of parsed.cards) {
    const current = byEmail.get(row.email);
    const teamMemberId = memberByEmail.get(row.email);
    const company = { ...row, ...(teamMemberId ? { teamMemberId } : {}) };
    if (!current) {
      const id = uniqueSlug(slugify(row.firstName, row.lastName), taken);
      taken.add(id);
      await cards().doc(id).set({ ...company, status: "active", views: 0, saves: 0, leads: 0, createdAtMs: now, updatedAtMs: now });
      stats.created++;
    } else if (current.rowHash !== row.rowHash || current.status !== "active" || current.teamMemberId !== teamMemberId) {
      await cards().doc(current.id).update({ ...company, status: "active", updatedAtMs: now });
      if (current.status === "active") stats.updated++;
      else stats.reactivated++;
    } else {
      stats.unchanged++;
    }
  }

  // An unreadable or emptied tab must not switch every card off.
  if (parsed.cards.length > 0) {
    const listed = new Set(parsed.cards.map((c) => c.email));
    for (const card of existing) {
      if (card.status === "active" && !listed.has(card.email)) {
        await cards().doc(card.id).update({ status: "inactive", updatedAtMs: now });
        stats.deactivated++;
      }
    }
  }
  return stats;
}

// ----- contacts visitors send back -----------------------------------------------

export async function addLead(card: BusinessCard, input: Omit<Lead, "id" | "cardId" | "ownerEmail" | "createdAtMs">): Promise<void> {
  await leads().add({ ...input, cardId: card.id, ownerEmail: card.email, createdAtMs: Date.now() });
  await bump(card.id, "leads");
}

/** Leads belong to the employee whose card collected them, newest first. */
export async function listLeads(ownerEmail: string): Promise<Lead[]> {
  const snap = await leads().where("ownerEmail", "==", ownerEmail.toLowerCase()).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Lead).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function deleteLead(ownerEmail: string, id: string): Promise<void> {
  const ref = leads().doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.ownerEmail !== ownerEmail.toLowerCase()) throw new HttpError(404, "Contact not found");
  await ref.delete();
}
