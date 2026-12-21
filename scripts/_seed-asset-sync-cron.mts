/**
 * Seed the cronJobs entry for the hourly MDM asset sync (Jamf + NinjaOne).
 * Usage: npx tsx scripts/_seed-asset-sync-cron.mts
 */
import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { adminDb } = await import("../lib/firebase-admin");
const { COLLECTIONS } = await import("../lib/schema");
const { Timestamp } = await import("../lib/db/admin-shim");

if (!adminDb) throw new Error("adminDb unavailable — check DATA_BACKEND/DATABASE_URL");

const snap = await adminDb.collection(COLLECTIONS.CRON_JOBS).where("key", "==", "asset-sync").get();
if (snap.docs.length) {
  console.log("asset-sync job already registered:", snap.docs[0].id);
} else {
  const ref = await adminDb.collection(COLLECTIONS.CRON_JOBS).add({
    key: "asset-sync",
    name: "Asset Inventory Sync (Jamf + NinjaOne)",
    description: "Hourly inbound sync of Jamf and NinjaOne devices into userAssets, matched to team members.",
    endpoint: "/api/cron/asset-sync",
    intervalMinutes: 60,
    enabled: true,
    runningSince: null,
    nextRunAt: null,
    lastRunAt: null,
    lastStatus: null,
    runCount: 0,
    consecutiveFailures: 0,
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  });
  console.log("Registered asset-sync cron job:", ref.id);
}
process.exit(0);
