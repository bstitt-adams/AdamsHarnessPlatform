import { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS } from "@/lib/schema";
import { Timestamp } from "@/lib/db/admin-shim";
import { syncEntra } from "@/lib/entra/sync";

/**
 * GET /api/cron/entra-sync — Cron Manager entry point.
 *
 * Pulls the Entra directory via Microsoft Graph app-only auth (User.Read.All
 * on AdamsPlatform-ReceiptImport) and runs the same syncEntra pipeline as the
 * admin button. Logs a systemChangelog entry when the run changed anything.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}`.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: "Cron secret not configured." }, { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }
  if (!adminDb) {
    return Response.json({ error: "Database service unavailable" }, { status: 503 });
  }

  try {
    const stats = await syncEntra();
    const changed = stats.created + stats.updated + stats.inactivated + stats.reactivated;
    if (changed > 0) {
      await adminDb.collection(COLLECTIONS.SYSTEM_CHANGELOG).add({
        component: "entra-sync",
        environment: "azure",
        summary: `Entra directory sync: ${stats.created} created, ${stats.updated} updated, ${stats.inactivated} inactivated, ${stats.reactivated} reactivated, ${stats.newHiresLinked} new-hire links refreshed`,
        actor: "cron",
        createdAt: Timestamp.now(),
      });
    }
    return Response.json({ ok: true, stats });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Sync failed";
    // A 401/403 here almost always means User.Read.All consent hasn't been granted
    return Response.json({ error: msg }, { status: 502 });
  }
}
