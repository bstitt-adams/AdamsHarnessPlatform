/**
 * syncHires — push the 2026 NEW HIRES workbook into teamMembers.
 *
 * Identity chain: onboardingSyncKey (set by prior syncs) → eeCode →
 * emailPrimary → create. Member docs only ever get whitelisted new-hire
 * fields — auth, role, avatar, departments are never touched.
 *
 * Sensitive checklist detail lands in teamMembers/{id}/onboarding/detail
 * (admin-only per access-rules); the member doc carries only a sanitized
 * onboardingSummary for dashboards.
 */
import { createHash } from "node:crypto";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS } from "@/lib/schema";
import { Timestamp } from "@/lib/db/admin-shim";
import { parseWorkbook, type ParsedHire, type OnboardingStage } from "./parse";

export interface SyncStats {
  parsed: number;
  created: number;
  updated: number;
  unchanged: number;
  archived: number;
  /** workbook rows sharing a syncKey (last-processed row wins) */
  duplicates: { hire: string; sheet: string; rowIndex: number }[];
  errors: { hire: string; error: string }[];
  runId?: string;
}

interface MemberLite {
  id: string;
  eeCode?: string;
  emailPrimary?: string;
  status?: string;
  onboardingSyncKey?: string;
  onboardingSummary?: { rowHash?: string };
  [k: string]: unknown;
}

const summaryOf = (h: ParsedHire) => ({
  stage: h.stage,
  missingPreHire: h.missing.preHire,
  missingOnboarding: h.missing.onboarding,
  missingPostHire: h.missing.postHire,
  hireDate: h.hireDate || undefined,
  onboardingDate: h.onboardingDate || undefined,
  location: h.location || undefined,
  jobsite: h.jobsite || undefined,
  supervisor: h.supervisor || undefined,
  sheet: h.sheet,
  rowHash: h.rowHash,
});

const memberFields = (h: ParsedHire, existing?: MemberLite) => ({
  firstName: h.firstName,
  lastName: h.lastName,
  ...(h.email && !existing?.emailPrimary ? { emailPrimary: h.email } : {}),
  ...(h.phone ? { mobile: h.phone } : {}),
  ...(h.position ? { title: h.position, jobTitleRaw: h.position } : {}),
  ...(h.location ? { location: h.location } : {}),
  ...(h.eeCode ? { eeCode: h.eeCode } : {}),
  // don't downgrade an active employee — only mark pending/onboarding statuses
  ...(existing && !["pending", "onboarding"].includes(String(existing.status))
    ? {}
    : { status: h.stage === "complete" ? "pending" : "onboarding" }),
  onboardingSummary: summaryOf(h),
  onboardingSyncKey: h.syncKey,
  sourceWorkbook: "2026 NEW HIRES",
  sourceSheet: h.sheet,
  sourceRow: h.rowIndex,
  updatedAt: Timestamp.now(),
});

const detailDoc = (h: ParsedHire) => ({
  id: "detail",
  sheet: h.sheet,
  rowIndex: h.rowIndex,
  syncKey: h.syncKey,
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
  position: h.position || null,
  location: h.location || null,
  supervisor: h.supervisor || null,
  jobsite: h.jobsite || null,
  source: h.source || null,
  fee: h.fee || null,
  phone: h.phone || null,
  email: h.email || null,
  checklist: h.checklist,
  itNeeds: h.checklist.itNeeds?.value || null,
  vehicleNeeds: h.checklist.vehicleNeeds?.value || null,
  tshirtSize: h.checklist.tshirtSize?.value || null,
  gloveSize: h.checklist.gloveSize?.value || null,
  translator: h.checklist.translator?.value || null,
  archived: false,
  syncedAt: Timestamp.now(),
});

export async function syncHires(bytes: ArrayBuffer | Buffer | Uint8Array): Promise<SyncStats> {
  if (!adminDb) throw new Error("Database unavailable");
  const hires = await parseWorkbook(bytes);
  const stats: SyncStats = { parsed: hires.length, created: 0, updated: 0, unchanged: 0, archived: 0, duplicates: [], errors: [] };

  const membersSnap = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).get();
  const members = membersSnap.docs.map((d) => ({ ...(d.data() as MemberLite), id: d.id }));
  const bySyncKey = new Map(members.filter((m) => m.onboardingSyncKey).map((m) => [m.onboardingSyncKey!, m]));
  const byEe = new Map(members.filter((m) => m.eeCode).map((m) => [m.eeCode!, m]));
  const byEmail = new Map(
    members.filter((m) => m.emailPrimary).map((m) => [String(m.emailPrimary).toLowerCase(), m]),
  );

  const seen = new Set<string>();

  for (const h of hires) {
    if (seen.has(h.syncKey))
      stats.duplicates.push({ hire: `${h.firstName} ${h.lastName}`, sheet: h.sheet, rowIndex: h.rowIndex });
    seen.add(h.syncKey);
    try {
      const match =
        bySyncKey.get(h.syncKey) ??
        (h.eeCode ? byEe.get(h.eeCode) : undefined) ??
        (h.email ? byEmail.get(h.email) : undefined);

      if (!match) {
        const ref = adminDb.collection(COLLECTIONS.TEAM_MEMBERS).doc();
        await ref.set({
          ...memberFields(h),
          role: "team",
          status: h.stage === "complete" ? "pending" : "onboarding",
          createdAt: Timestamp.now(),
        });
        await ref.collection("onboarding").doc("detail").set(detailDoc(h));
        bySyncKey.set(h.syncKey, { id: ref.id, onboardingSyncKey: h.syncKey });
        if (h.eeCode) byEe.set(h.eeCode, { id: ref.id });
        stats.created++;
        continue;
      }

      // rowHash covers the raw row — if it matches, every derived field is
      // identical, so skip both writes entirely.
      if (match.onboardingSummary?.rowHash === h.rowHash) {
        stats.unchanged++;
        continue;
      }
      const ref = adminDb.collection(COLLECTIONS.TEAM_MEMBERS).doc(match.id);
      await ref.set(memberFields(h, match), { merge: true });
      await ref.collection("onboarding").doc("detail").set(detailDoc(h));
      stats.updated++;
    } catch (e) {
      stats.errors.push({ hire: `${h.firstName} ${h.lastName}`, error: e instanceof Error ? e.message : String(e) });
    }
  }

  // Archive synced hires absent from this workbook — never touch unsynced members
  for (const m of members) {
    const key = m.onboardingSyncKey;
    if (!key || seen.has(key)) continue;
    try {
      const obRef = adminDb.collection(COLLECTIONS.TEAM_MEMBERS).doc(m.id).collection("onboarding").doc("detail");
      const ob = await obRef.get();
      if (ob.exists && !ob.data()?.archived) {
        await obRef.set({ archived: true, syncedAt: Timestamp.now() }, { merge: true });
        await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).doc(m.id).set(
          { onboardingSummary: { ...(m.onboardingSummary ?? {}), stage: "complete" as OnboardingStage, archived: true }, updatedAt: Timestamp.now() },
          { merge: true },
        );
        stats.archived++;
      }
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
    summary: JSON.stringify({ parsed: stats.parsed, created: stats.created, updated: stats.updated, archived: stats.archived, duplicates: stats.duplicates.length, errors: stats.errors.length }),
  });
  stats.runId = runRef.id;
  return stats;
}

/** Quick integrity hash for the whole parsed set — useful in logs. */
export const workbookDigest = (bytes: ArrayBuffer | Buffer | Uint8Array) =>
  createHash("sha256").update(Buffer.from(bytes as ArrayBuffer)).digest("hex").slice(0, 16);
