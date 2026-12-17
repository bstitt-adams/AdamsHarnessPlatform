/**
 * Migrate existing hires-created teamMembers docs to the new newHires collection.
 *
 * For each member created by the 2026 NEW HIRES workbook sync
 * (sourceWorkbook === "2026 NEW HIRES" or onboardingSummary present):
 *   1. build the newHires doc from member fields + onboardingSummary +
 *      teamMembers/{id}/onboarding/detail
 *   2. pure stubs (no firebaseUid/entraOid/authUid/users doc, status in
 *      pending|onboarding, no data beyond sync fields) → DELETE the member doc
 *   3. real members → keep; the newHires doc links to them
 *
 * Default: dry-run — prints the plan. Pass --apply to execute.
 * Usage: npx tsx scripts/_migrate-hires-to-newHires.mts [--apply]
 */
import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { adminDb } = await import("../lib/firebase-admin");
const { COLLECTIONS } = await import("../lib/schema");
const { Timestamp } = await import("../lib/db/admin-shim");
const { buildMemberMaps, matchMember } = await import("../lib/team-members/match");

if (!adminDb) throw new Error("adminDb unavailable — check DATA_BACKEND/DATABASE_URL");
const APPLY = process.argv.includes("--apply");
console.log(APPLY ? "=== APPLY MODE ===" : "=== DRY RUN (pass --apply to execute) ===");

const membersSnap = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).get();
const all = membersSnap.docs.map((d) => ({ ...(d.data() as any), id: d.id }));
const candidates = all.filter(
  (m) => m.sourceWorkbook === "2026 NEW HIRES" || m.onboardingSummary || m.onboardingSyncKey,
);
console.log(`teamMembers total: ${all.length} — hires-sourced candidates: ${candidates.length}`);

// non-hires members get indexed first so link matching covers everyone
const maps = buildMemberMaps(all);

// a member is a "pure stub" when nothing but the hires sync ever touched it:
// no auth links and status is still the workbook-assigned one
const isPureStub = (m: any) =>
  !m.firebaseUid && !m.authUid && !m.entraOid &&
  ["pending", "onboarding"].includes(String(m.status ?? ""));

let created = 0, linked = 0, stubs = 0, kept = 0;
const deleteList: { id: string; name: string }[] = [];

for (const m of candidates) {
  const detailSnap = await adminDb
    .collection(COLLECTIONS.TEAM_MEMBERS).doc(m.id)
    .collection("onboarding").doc("detail").get();
  const detail = detailSnap.exists ? (detailSnap.data() as any) : null;
  const sum = m.onboardingSummary ?? {};

  const syncKey =
    detail?.syncKey ?? m.onboardingSyncKey ??
    (m.eeCode ? `ee_${m.eeCode}` : `ln_${(m.lastName ?? "").toLowerCase()}_${(m.firstName ?? "").toLowerCase()}_${sum.hireDate ?? ""}`);

  const hit = matchMember(maps, {
    eeCode: m.eeCode ?? detail?.eeCode,
    email: (m.emailPrimary ?? detail?.email ?? "").toLowerCase() || undefined,
    firstName: m.firstName,
    lastName: m.lastName,
  });
  // never link a row to the stub itself — a stub gets deleted; link only to
  // OTHER members that matched (entra-synced real members)
  const linkedMember = hit && hit.member.id !== m.id ? hit.member : null;

  const doc = {
    firstName: m.firstName ?? detail?.firstName ?? "",
    lastName: m.lastName ?? detail?.lastName ?? "",
    eeCode: m.eeCode ?? detail?.eeCode ?? null,
    email: (m.emailPrimary ?? detail?.email) || null,
    phone: m.mobile ?? detail?.phone ?? null,
    position: m.title ?? detail?.position ?? null,
    location: m.location ?? detail?.location ?? null,
    jobsite: detail?.jobsite ?? sum.jobsite ?? null,
    supervisor: detail?.supervisor ?? sum.supervisor ?? null,
    source: detail?.source ?? null,
    fee: detail?.fee ?? null,
    sheet: detail?.sheet ?? sum.sheet ?? m.sourceSheet ?? "unknown",
    rowIndex: detail?.rowIndex ?? m.sourceRow ?? 0,
    rowHash: detail?.rowHash ?? sum.rowHash ?? `migrated-${m.id}`,
    stage: detail?.stage ?? sum.stage ?? "complete",
    missing: detail?.missing ?? {
      preHire: sum.missingPreHire ?? 0,
      onboarding: sum.missingOnboarding ?? 0,
      postHire: sum.missingPostHire ?? 0,
    },
    dates: detail?.dates ?? { onboarding: sum.onboardingDate ?? null, hire: sum.hireDate ?? null, days60: null, days90: null, months6: null },
    checklist: detail?.checklist ?? {},
    itNeeds: detail?.itNeeds ?? null,
    vehicleNeeds: detail?.vehicleNeeds ?? null,
    tshirtSize: detail?.tshirtSize ?? null,
    gloveSize: detail?.gloveSize ?? null,
    translator: detail?.translator ?? null,
    archived: detail?.archived ?? sum.archived ?? false,
    teamMemberId: linkedMember?.id ?? (isPureStub(m) ? null : m.id),
    memberName: linkedMember
      ? `${linkedMember.firstName ?? ""} ${linkedMember.lastName ?? ""}`.trim()
      : isPureStub(m) ? null : `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim(),
    entraOid: linkedMember?.entraOid ?? m.entraOid ?? null,
    linkMatchedBy: linkedMember ? hit!.matchedBy : null,
    entraStatus: (linkedMember ?? (isPureStub(m) ? null : m))?.entraOid
      ? "confirmed"
      : (linkedMember ?? (!isPureStub(m) ? m : null)) ? "awaiting-entra" : "no-member",
    sourceWorkbook: "2026 NEW HIRES",
    syncedAt: Timestamp.now(),
    createdAt: m.createdAt ?? Timestamp.now(),
  };

  if (APPLY) {
    await adminDb.collection(COLLECTIONS.NEW_HIRES).doc(syncKey).set(doc, { merge: true });
  }
  created++;
  if (linkedMember || !isPureStub(m)) linked++;
  console.log(`  ${doc.stage.padEnd(10)} ${doc.firstName} ${doc.lastName}  → newHires/${syncKey}  (${doc.entraStatus})`);

  if (isPureStub(m)) {
    stubs++;
    deleteList.push({ id: m.id, name: `${m.firstName} ${m.lastName}` });
  } else {
    kept++;
  }
}

console.log(`\nnewHires docs: ${created} (${linked} linked)`);
console.log(`pure stubs to delete: ${stubs}, members kept+linked: ${kept}`);
if (deleteList.length) {
  console.log("DELETE LIST:");
  for (const d of deleteList) console.log(`  - ${d.id}  ${d.name}`);
}

if (APPLY) {
  for (const d of deleteList) {
    // remove onboarding subdocs first, then the member doc
    const sub = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).doc(d.id).collection("onboarding").get();
    for (const s of sub.docs) await s.ref.delete();
    await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).doc(d.id).delete();
  }
  console.log(`deleted ${deleteList.length} stub member doc(s)`);
} else {
  console.log("\n(dry run — nothing written)");
}
process.exit(0);
