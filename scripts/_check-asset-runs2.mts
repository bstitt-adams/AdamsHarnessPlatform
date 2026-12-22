import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { adminDb } = await import("../lib/firebase-admin");
const snap = await adminDb!.collection("assetSyncRuns").orderBy("startedAt", "desc").limit(3).get();
for (const d of snap.docs) {
  const v = d.data();
  console.log(JSON.stringify({ provider: v.provider, status: v.status, total: v.totalRemoteRecords, matched: v.matchedAssets, created: v.createdAssets, updated: v.updatedAssets, skipped: v.skippedRecords, msg: (v.error || v.summary || "").slice(0, 200), at: v.startedAt?.toMillis ? new Date(v.startedAt.toMillis()).toISOString() : v.startedAt }));
}
const assets = await adminDb!.collection("userAssets").get();
let withOwner = 0, jamf = 0, ninja = 0;
for (const d of assets.docs) {
  const v = d.data();
  if (v.assignedToEmail || v.assignedToTeamMemberId || v.assignedToUid) withOwner++;
  if ((v.sourceProvider || v.provider || "") === "jamf") jamf++;
  if ((v.sourceProvider || v.provider || "") === "ninjaOne") ninja++;
}
console.log("userAssets total:", assets.size, "withOwner:", withOwner, "jamf:", jamf, "ninja:", ninja);
process.exit(0);
