/**
 * syncEntra — pull the Entra directory and make teamMembers match it.
 * Entra is the directory of record: unmatched users become members tagged
 * sourceDirectory:"entra" + entraSyncBatch (purgeable via
 * scripts/_purge-entra-members.mts); matched members get entra-managed fields
 * updated when the Entra value differs; accountEnabled drives status.
 *
 * Status rules: accountEnabled:false → "inactive" (entraOid-linked members
 * only); accountEnabled:true → "active" when currently inactive. pending /
 * onboarding statuses are left alone — other pipelines own those states.
 *
 * After the member pass, unconfirmed newHires docs are relinked so rows
 * confirm as accounts appear.
 */
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS } from "@/lib/schema";
import { Timestamp } from "@/lib/db/admin-shim";
import { buildMemberMaps, indexMember, matchMember, type MemberLite } from "@/lib/team-members/match";
import { entraNames, fetchEntraUsers, type EntraUser } from "./directory";

export interface EntraSyncStats {
  pulled: number;
  matched: number;
  created: number;
  updated: number;
  unchanged: number;
  inactivated: number;
  reactivated: number;
  /** entraOid-linked members absent from this pull — reported, never touched */
  missingFromPull: { id: string; name: string }[];
  newHiresLinked: number;
  errors: { user: string; error: string }[];
  dryRun: boolean;
  runId?: string;
}

/** member field ← Entra user (empty Entra values never overwrite existing data) */
function mappedFields(u: EntraUser): Record<string, string> {
  const names = entraNames(u);
  const mail = (u.mail ?? "").trim();
  const upn = (u.userPrincipalName ?? "").trim();
  const fields: Record<string, string> = {
    firstName: names.firstName,
    lastName: names.lastName,
    emailPrimary: mail || upn,
    mobile: (u.mobilePhone ?? "").trim(),
    workPhone: (u.businessPhones?.[0] ?? "").trim(),
    title: (u.jobTitle ?? "").trim(),
    jobTitleRaw: (u.jobTitle ?? "").trim(),
    location: (u.officeLocation ?? "").trim(),
    eeCode: (u.employeeId ?? "").trim(),
    workforceDepartmentName: (u.department ?? "").trim(),
  };
  if (mail && upn && upn.toLowerCase() !== mail.toLowerCase()) fields.emailSecondary = upn;
  return fields;
}

interface NewHireLite {
  id: string;
  firstName?: string;
  lastName?: string;
  eeCode?: string;
  email?: string;
  teamMemberId?: string;
  memberName?: string;
  entraOid?: string;
  entraStatus?: string;
}

export async function syncEntra(opts: { dryRun?: boolean } = {}): Promise<EntraSyncStats> {
  const dryRun = opts.dryRun === true;
  if (!adminDb) throw new Error("Database unavailable");

  const users = await fetchEntraUsers();
  const stats: EntraSyncStats = {
    pulled: users.length, matched: 0, created: 0, updated: 0, unchanged: 0,
    inactivated: 0, reactivated: 0, missingFromPull: [], newHiresLinked: 0,
    errors: [], dryRun,
  };
  const batch = `entra-${Date.now()}`;

  const membersSnap = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).get();
  const members = membersSnap.docs.map((d) => ({ ...(d.data() as MemberLite), id: d.id }));
  const maps = buildMemberMaps(members);
  const seenOids = new Set<string>();

  for (const u of users) {
    seenOids.add(u.id);
    const label = u.displayName ?? u.userPrincipalName ?? u.id;
    try {
      const wanted = mappedFields(u);
      const hit = matchMember(maps, {
        entraOid: u.id,
        eeCode: wanted.eeCode || undefined,
        email: wanted.emailPrimary || undefined,
        firstName: wanted.firstName,
        lastName: wanted.lastName,
      });

      if (!hit) {
        const doc = {
          ...wanted,
          expertise: "",
          role: "team",
          status: u.accountEnabled ? "active" : "inactive",
          entraOid: u.id,
          entraSyncedAt: Timestamp.now(),
          entraAccountEnabled: u.accountEnabled,
          entraUserType: u.userType,
          entraManagedFields: Object.keys(wanted),
          entraSyncBatch: batch,
          sourceDirectory: "entra",
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        };
        if (!dryRun) {
          const ref = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).add(doc);
          indexMember(maps, { ...doc, id: ref.id });
        }
        stats.created++;
        continue;
      }

      stats.matched++;
      const m = hit.member;
      const patch: Record<string, unknown> = {};
      const written: string[] = [];

      for (const [field, val] of Object.entries(wanted)) {
        if (val && String(m[field] ?? "") !== val) {
          patch[field] = val;
          written.push(field);
        }
      }
      if (m.entraOid !== u.id) { patch.entraOid = u.id; written.push("entraOid"); }
      if (m.entraAccountEnabled !== u.accountEnabled) {
        patch.entraAccountEnabled = u.accountEnabled;
        written.push("entraAccountEnabled");
      }
      if (m.entraUserType !== u.userType) { patch.entraUserType = u.userType; written.push("entraUserType"); }
      if (!m.entraSyncedAt) patch.entraSyncedAt = Timestamp.now();

      // status transitions — entraOid-linked members only, pending/onboarding untouched
      if (!u.accountEnabled && m.status !== "inactive") {
        patch.status = "inactive";
        written.push("status");
        stats.inactivated++;
      } else if (u.accountEnabled && m.status === "inactive") {
        patch.status = "active";
        written.push("status");
        stats.reactivated++;
      }

      if (!written.length) {
        stats.unchanged++;
        continue;
      }

      patch.entraManagedFields = [...new Set([...(m.entraManagedFields as string[] | undefined) ?? [], ...written])];
      patch.updatedAt = Timestamp.now();
      if (!dryRun) {
        await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).doc(m.id).set(patch, { merge: true });
        Object.assign(m, patch);
      }
      stats.updated++;
    } catch (e) {
      stats.errors.push({ user: label, error: e instanceof Error ? e.message : String(e) });
    }
  }

  // Members linked to OIDs absent from this pull — report only
  for (const m of members) {
    if (m.entraOid && !seenOids.has(m.entraOid)) {
      stats.missingFromPull.push({ id: m.id, name: `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim() || m.id });
    }
  }

  // Backfill unconfirmed newHires rows against the refreshed members
  try {
    const hiresSnap = await adminDb.collection(COLLECTIONS.NEW_HIRES).get();
    for (const d of hiresSnap.docs) {
      const h = { ...(d.data() as NewHireLite), id: d.id };
      if (h.entraStatus === "confirmed") continue;
      const hit = matchMember(maps, {
        eeCode: h.eeCode, email: h.email, firstName: h.firstName, lastName: h.lastName,
      });
      const entraStatus = hit ? (hit.member.entraOid ? "confirmed" : "awaiting-entra") : "no-member";
      const patch = {
        teamMemberId: hit?.member.id,
        memberName: hit ? `${hit.member.firstName ?? ""} ${hit.member.lastName ?? ""}`.trim() : undefined,
        entraOid: hit?.member.entraOid,
        linkMatchedBy: hit?.matchedBy === "entraOid" ? "email" : hit?.matchedBy,
        entraStatus,
        syncedAt: Timestamp.now(),
      };
      if (h.teamMemberId === patch.teamMemberId && h.entraStatus === patch.entraStatus) continue;
      if (!dryRun) await adminDb.collection(COLLECTIONS.NEW_HIRES).doc(h.id).set(patch, { merge: true });
      stats.newHiresLinked++;
    }
  } catch { /* collection may not exist yet on first deploy — best-effort */ }

  if (!dryRun) {
    const runRef = adminDb.collection(COLLECTIONS.SYNC_RUNS).doc();
    await runRef.set({
      id: runRef.id,
      job: "entra-sync",
      startedAt: Timestamp.now(),
      finishedAt: Timestamp.now(),
      status: stats.errors.length ? "error" : "success",
      triggeredBy: "entra-sync",
      summary: JSON.stringify({
        pulled: stats.pulled, matched: stats.matched, created: stats.created,
        updated: stats.updated, inactivated: stats.inactivated,
        reactivated: stats.reactivated, missingFromPull: stats.missingFromPull.length,
        newHiresLinked: stats.newHiresLinked, errors: stats.errors.length,
      }),
    });
    stats.runId = runRef.id;
  }
  return stats;
}
