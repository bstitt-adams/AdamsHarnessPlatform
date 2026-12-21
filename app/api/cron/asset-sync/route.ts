import { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS } from "@/lib/schema";
import { Timestamp } from "@/lib/db/admin-shim";
import { resolveAssetIntegrationConfig } from "@/lib/asset-integrations/config";
import { runInboundSync } from "@/lib/asset-integrations/sync";
import type { AssetProvider } from "@/lib/schema";

/**
 * GET /api/cron/asset-sync — Cron Manager entry point.
 *
 * Hourly inbound sync of every enabled MDM provider (Jamf, NinjaOne) into
 * userAssets: remote devices are matched to team members (email, then strong
 * name match) and reconciled so /portal/my-assets, the Assets admin page, and
 * the Telegram/Teams my-assets queries all read cached Postgres data instead
 * of hitting the vendors live.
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

  const config = await resolveAssetIntegrationConfig();
  // A provider is runnable when direct creds exist OR the source isn't pinned
  // to direct (auto/hermes route through the Hermes agent's own integrations).
  const providers: { provider: AssetProvider; enabled: boolean }[] = [
    { provider: "jamf", enabled: config.jamf.enabled || (config.jamf.source || "auto") !== "direct" },
    { provider: "ninjaOne", enabled: config.ninjaOne.enabled || (config.ninjaOne.source || "auto") !== "direct" },
  ];
  const enabled = providers.filter((p) => p.enabled);
  if (!enabled.length) {
    return Response.json({ ok: true, skipped: true, reason: "No asset providers enabled (Jamf/NinjaOne credentials unset)." });
  }

  const actor = { uid: "cron-asset-sync", name: "asset-sync" };
  const db = adminDb;
  // Providers run in parallel — Hermes agent turns are slow enough that a
  // serial two-provider sync can exceed the runner's fetch timeout.
  const results = await Promise.all(enabled.map(async ({ provider }) => {
    try {
      const pc = provider === "jamf" ? config.jamf : config.ninjaOne;
      console.log(`[asset-sync] ${provider} config: enabled=${pc.enabled} source=${pc.source} baseUrl=${pc.baseUrl} clientId=${(pc.clientId || "").slice(0, 10)}… csLen=${(pc.clientSecret || "").length} csTail=…${(pc.clientSecret || "").slice(-4)} flags=${JSON.stringify({ syncComputers: (pc as any).syncComputers, syncMobileDevices: (pc as any).syncMobileDevices, createMode: (pc as any).createMode })}`);
      const result = await runInboundSync(provider, config, actor);
      const changed = result.createdAssets + result.updatedAssets;
      if (changed > 0) {
        await db.collection(COLLECTIONS.SYSTEM_CHANGELOG).add({
          component: "asset-sync",
          environment: "azure",
          summary: `${provider} inbound sync: ${result.createdAssets} imported, ${result.updatedAssets} updated, ${result.matchedAssets} matched, ${result.skippedRecords} skipped of ${result.totalRemoteRecords}`,
          actor: "cron",
          createdAt: Timestamp.now(),
        });
      }
      return result;
    } catch (error) {
      return { provider, status: "failed", message: error instanceof Error ? error.message : "sync failed" };
    }
  }));

  const ok = results.every((r) => r.status !== "failed");
  return Response.json({ ok, results }, { status: ok ? 200 : 502 });
}
