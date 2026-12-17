/**
 * Purge Entra-sourced team members — the escape hatch if entra-sync created
 * members you didn't want.
 *
 * Default: report only. Pass --apply to delete every member with
 * sourceDirectory === "entra". Members that have since gained auth links
 * (firebaseUid/authUid) are listed separately and require --include-linked.
 *
 * Usage: npx tsx scripts/_purge-entra-members.mts [--apply] [--include-linked]
 */
import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { adminDb } = await import("../lib/firebase-admin");
const { COLLECTIONS } = await import("../lib/schema");

if (!adminDb) throw new Error("adminDb unavailable — check DATA_BACKEND/DATABASE_URL");
const APPLY = process.argv.includes("--apply");
const INCLUDE_LINKED = process.argv.includes("--include-linked");
console.log(APPLY ? "=== APPLY MODE ===" : "=== REPORT ONLY (pass --apply to delete) ===");

const snap = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).get();
const entra = snap.docs
  .map((d) => ({ ...(d.data() as any), id: d.id }))
  .filter((m) => m.sourceDirectory === "entra");

const linked = entra.filter((m) => m.firebaseUid || m.authUid);
const unlinked = entra.filter((m) => !m.firebaseUid && !m.authUid);

console.log(`entra-sourced members: ${entra.length} (${unlinked.length} unlinked, ${linked.length} auth-linked)`);
for (const m of entra) {
  const flags = [m.status, m.firebaseUid || m.authUid ? "auth-linked" : ""].filter(Boolean).join(", ");
  console.log(`  ${m.id}  ${m.firstName ?? ""} ${m.lastName ?? ""}  <${m.emailPrimary ?? "-"}>  [${flags}]`);
}

const toDelete = INCLUDE_LINKED ? entra : unlinked;
if (APPLY) {
  for (const m of toDelete) {
    await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).doc(m.id).delete();
  }
  console.log(`deleted ${toDelete.length} member doc(s)`);
  if (!INCLUDE_LINKED && linked.length) {
    console.log(`skipped ${linked.length} auth-linked members (pass --include-linked to force)`);
  }
}
process.exit(0);
