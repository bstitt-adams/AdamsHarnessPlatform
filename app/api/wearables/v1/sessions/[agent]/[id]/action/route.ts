import type { NextRequest } from "next/server";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { HttpError } from "@/lib/adams-harness/server-store";
import { preflight, readJson, respond } from "@/lib/wearables/http";
import { sessionParams } from "@/lib/wearables/params";
import { actionSchema } from "@/lib/wearables/policy";
import { actOnSession } from "@/lib/wearables/service";
import { requireDevice } from "@/lib/wearables/store";

export const OPTIONS = preflight;

/** POST /api/wearables/v1/sessions/{agent}/{id}/action — approve, deny, stop or sleep. */
export function POST(request: NextRequest, { params }: { params: Promise<{ agent: string; id: string }> }) {
  return respond(request, async () => {
    const { device, settings } = await requireDevice(request);
    if (isRateLimited(`wearable-write:${device.id}`, 10, 60_000)) throw new HttpError(429, "Too many requests");
    const { agent, id } = await sessionParams(params);
    const { action } = await readJson(request, actionSchema);
    await actOnSession(device, settings, agent, id, action);
    return { ok: true };
  });
}
