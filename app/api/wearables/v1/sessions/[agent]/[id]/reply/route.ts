import type { NextRequest } from "next/server";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { HttpError } from "@/lib/adams-harness/server-store";
import { preflight, readJson, respond } from "@/lib/wearables/http";
import { sessionParams } from "@/lib/wearables/params";
import { replySchema } from "@/lib/wearables/policy";
import { replyToSession } from "@/lib/wearables/service";
import { requireDevice } from "@/lib/wearables/store";

export const OPTIONS = preflight;

/** POST /api/wearables/v1/sessions/{agent}/{id}/reply — answer an agent. */
export function POST(request: NextRequest, { params }: { params: Promise<{ agent: string; id: string }> }) {
  return respond(request, async () => {
    const { device, settings } = await requireDevice(request);
    if (isRateLimited(`wearable-write:${device.id}`, 10, 60_000)) throw new HttpError(429, "Too many requests");
    const { agent, id } = await sessionParams(params);
    const { text } = await readJson(request, replySchema);
    await replyToSession(device, settings, agent, id, text);
    return { ok: true };
  });
}
