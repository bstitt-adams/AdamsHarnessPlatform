/**
 * syncHires — push the 2026 NEW HIRES workbook into the `newHires` collection.
 *
 * The workbook is a checklist tracker, NOT a member source: Entra (via
 * entra-sync) is the directory of record for teamMembers. Each workbook row
 * becomes a newHires doc keyed by its syncKey, carrying the full checklist,
 * plus a link pass that matches the row to a member and confirms whether the
 * person has an Entra account:
 *   confirmed      — linked member has entraOid
 *   awaiting-entra — member exists, no entraOid yet
 *   no-member      — nothing matched (account not created/synced yet)
 */
import { createHash } from "node:crypto";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS } from "@/lib/schema";
import { Timestamp } from "@/lib/db/admin-shim";
import { buildMemberMaps, matchMember, type MemberLite } from "@/lib/team-members/match";
import { parseWorkbook, type ParsedHire } from "./parse";

export interface SyncStats {
  parsed: number;
  created: number;
  updated: number;
  unchanged: number;
  archived: number;
  /** rows matched to a member this run */
  linked: number;
  confirmed: number;
  awaitingEntra: number;
  /** workbook rows sharing a syncKey (last-processed row wins) */
  duplicates: { hire: string; sheet: string; rowIndex: number }[];
  errors: { hire: string; error: string }[];
  runId?: string;
}

interface NewHireLite {
  id: string;
  rowHash?: string;
  archived?: boolean;
  teamMemberId?: string;
  entraStatus?: string;
  [k: string]: unknown;
}

const linkOf = (h: ParsedHire, maps: ReturnType<typeof buildMemberMaps>) => {
  const hit = matchMember(maps, {
    eeCode: h.eeCode || undefined,
    email: h.email || undefined,
    firstName: h.firstName,
    lastName: h.lastName,
  });
  return {
    teamMemberId: hit?.member.id,
    memberName: hit ? `${hit.member.firstName ?? ""} ${hit.member.lastName ?? ""}`.trim() : undefined,
    entraOid: hit?.member.entraOid,
    linkMatchedBy: hit ? (hit.matchedBy === "entraOid" ? "email" : hit.matchedBy) : undefined,
    entraStatus: (hit ? (hit.member.entraOid ? "confirmed" : "awaiting-entra") : "no-member") as
      | "confirmed" | "awaiting-entra" | "no-member",
    hit,
  };
};

const docFields = (h: ParsedHire, maps: ReturnType<typeof buildMemberMaps>) => {
  const link = linkOf(h, maps);
  return {
    doc: {
      firstName: h.firstName,
      lastName: h.lastName,
      ...(h.eeCode ? { eeCode: h.eeCode } : {}),
      ...(h.email ? { email: h.email } : {}),
      ...(h.phone ? { phone: h.phone } : {}),
      ...(h.position ? { position: h.position } : {}),
      ...(h.location ? { location: h.location } : {}),
      ...(h.jobsite ? { jobsite: h.jobsite } : {}),
      ...(h.supervisor ? { supervisor: h.supervisor } : {}),
      ...(h.source ? { source: h.source } : {}),
      ...(h.fee ? { fee: h.fee } : {}),
      sheet: h.sheet,
      rowIndex: h.rowIndex,
      rowHash: h.rowHash,
      stage: h.stage,
      missing: h.missing,
      dates: {
        onboarding: h.onboardingDate || null,
        hire: h.hireDate || null,
        days60: h.days60 || null,
        days90: h.days90 || null,
        months6: h.months6 || null,
      },
      checklist: h.checklist,
      itNeeds: h.checklist.itNeeds?.value || null,
      vehicleNeeds: h.checklist.vehicleNeeds?.value || null,
      tshirtSize: h.checklist.tshirtSize?.value || null,
      gloveSize: h.checklist.gloveSize?.value || null,
      translator: h.checklist.translator?.value || null,
      archived: false,
      teamMemberId: link.teamMemberId ?? null,
      memberName: link.memberName ?? null,
      entraOid: link.entraOid ?? null,
      linkMatchedBy: link.linkMatchedBy ?? null,
      entraStatus: link.entraStatus,
      sourceWorkbook: "2026 NEW HIRES",
      syncedAt: Timestamp.now(),
    },
    link,
  };
};

export async function syncHires(bytes: ArrayBuffer | Buffer | Uint8Array): Promise<SyncStats> {
  if (!adminDb) throw new Error("Database unavailable");
  const hires = await parseWorkbook(bytes);
  const stats: SyncStats = {
    parsed: hires.length, created: 0, updated: 0, unchanged: 0, archived: 0,
    linked: 0, confirmed: 0, awaitingEntra: 0, duplicates: [], errors: [],
  };

  const membersSnap = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).get();
  const maps = buildMemberMaps(membersSnap.docs.map((d) => ({ ...(d.data() as MemberLite), id: d.id })));

  const hiresSnap = await adminDb.collection(COLLECTIONS.NEW_HIRES).get();
  const existing = new Map(hiresSnap.docs.map((d) => [d.id, { ...(d.data() as NewHireLite), id: d.id }]));

  const seen = new Set<string>();

  for (const h of hires) {
    if (seen.has(h.syncKey))
      stats.duplicates.push({ hire: `${h.firstName} ${h.lastName}`, sheet: h.sheet, rowIndex: h.rowIndex });
    seen.add(h.syncKey);
    try {
      const { doc, link } = docFields(h, maps);
      const prev = existing.get(h.syncKey);

      // rowHash covers the raw row; if it + the link outcome are identical,
      // nothing changed — skip the write.
      if (
        prev?.rowHash === h.rowHash &&
        prev.teamMemberId === (link.teamMemberId ?? null) &&
        prev.entraStatus === link.entraStatus &&
        !prev.archived
      ) {
        stats.unchanged++;
      } else if (!prev) {
        await adminDb.collection(COLLECTIONS.NEW_HIRES).doc(h.syncKey).set({ ...doc, createdAt: Timestamp.now() });
        stats.created++;
      } else {
        await adminDb.collection(COLLECTIONS.NEW_HIRES).doc(h.syncKey).set(doc, { merge: true });
        stats.updated++;
      }

      if (link.hit) stats.linked++;
      if (link.entraStatus === "confirmed") stats.confirmed++;
      else if (link.entraStatus === "awaiting-entra") stats.awaitingEntra++;
    } catch (e) {
      stats.errors.push({ hire: `${h.firstName} ${h.lastName}`, error: e instanceof Error ? e.message : String(e) });
    }
  }

  // Archive rows absent from this workbook — they left the tracker
  for (const doc of existing.values()) {
    if (seen.has(doc.id) || doc.archived) continue;
    try {
      await adminDb.collection(COLLECTIONS.NEW_HIRES).doc(doc.id).set(
        { archived: true, syncedAt: Timestamp.now() },
        { merge: true },
      );
      stats.archived++;
    } catch { /* archive best-effort */ }
  }

  const runRef = adminDb.collection(COLLECTIONS.SYNC_RUNS).doc();
  await runRef.set({
    id: runRef.id,
    job: "new-hire-sync",
    startedAt: Timestamp.now(),
    finishedAt: Timestamp.now(),
    status: stats.errors.length ? "error" : "success",
    triggeredBy: "new-hires-sync",
    summary: JSON.stringify({ parsed: stats.parsed, created: stats.created, updated: stats.updated, archived: stats.archived, confirmed: stats.confirmed, awaitingEntra: stats.awaitingEntra, duplicates: stats.duplicates.length, errors: stats.errors.length }),
  });
  stats.runId = runRef.id;
  return stats;
}

/** Quick integrity hash for the whole parsed set — useful in logs. */
export const workbookDigest = (bytes: ArrayBuffer | Buffer | Uint8Array) =>
  createHash("sha256").update(Buffer.from(bytes as ArrayBuffer)).digest("hex").slice(0, 16);
