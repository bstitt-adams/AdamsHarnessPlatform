import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, HttpError, httpErrorResponse } from "@/lib/adams-harness/server-store";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { resolveDevinConfig } from "@/lib/devin/client";
import { getHermesHealth } from "@/lib/hermes/client";
import { getOpenAIApiKey } from "@/lib/openai-config";
import { settingsSchema } from "@/lib/wearables/policy";
import {
  createPairing,
  getSettings,
  listDevices,
  listEvents,
  revokeDevice,
  saveSettings,
} from "@/lib/wearables/store";
import { PAIR_QR_PREFIX } from "@/lib/wearables/tokens";

const actionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("pair") }),
  z.strictObject({ action: z.literal("revoke"), id: z.string().regex(/^[0-9a-f]{64}$/) }),
  z.strictObject({ action: z.literal("settings"), settings: settingsSchema }),
  z.strictObject({ action: z.literal("devinKey"), apiKey: z.string().trim().regex(/^cog_[A-Za-z0-9_-]{8,300}$/) }),
]);

function failure(error: unknown, label: string) {
  if (error instanceof ApiAuthError) return authErrorResponse(error);
  const http = httpErrorResponse(error);
  if (http) return http;
  console.error(label, { errorType: error instanceof Error ? error.name : "unknown" });
  return NextResponse.json({ error: "Wearables request failed" }, { status: 500 });
}

/** GET /api/admin/wearables — settings, paired devices, readiness and recent activity. */
export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request);
    const settings = await getSettings();
    const [devices, events, devin, hermes, speechKey] = await Promise.all([
      listDevices(),
      listEvents(),
      resolveDevinConfig(settings.devinOrgId),
      getHermesHealth().catch(() => ({ configured: false, healthy: false })),
      getOpenAIApiKey().catch(() => null),
    ]);
    return NextResponse.json({
      settings,
      devices,
      events,
      ready: {
        devin: Boolean(devin),
        hermes: hermes.configured && hermes.healthy,
        speech: Boolean(speechKey),
      },
    });
  } catch (error) {
    return failure(error, "Wearables admin load error");
  }
}

/** POST /api/admin/wearables — pair, revoke, update settings or store the Devin key. */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request);
    const parsed = actionSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new HttpError(400, "Invalid wearables request");
    const input = parsed.data;
    switch (input.action) {
      case "pair": {
        const { code, expiresAtMs } = await createPairing(actor);
        return NextResponse.json({ code, qr: PAIR_QR_PREFIX + code, expiresAtMs });
      }
      case "revoke":
        await revokeDevice(input.id);
        return NextResponse.json({ ok: true });
      case "settings":
        return NextResponse.json({ settings: await saveSettings(input.settings) });
      case "devinKey":
        // Write-only: the key is never returned to the browser.
        await getDb().collection("platformSecrets").doc("devin").set({ apiKey: input.apiKey }, { merge: true });
        return NextResponse.json({ ok: true });
    }
  } catch (error) {
    return failure(error, "Wearables admin action error");
  }
}
