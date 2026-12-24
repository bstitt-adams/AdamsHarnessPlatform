import type { NextRequest } from "next/server";
import { preflight, respond, viewport } from "@/lib/wearables/http";
import { sessionParams } from "@/lib/wearables/params";
import { loadSession } from "@/lib/wearables/service";
import { requireDevice } from "@/lib/wearables/store";

export const OPTIONS = preflight;

/** GET /api/wearables/v1/sessions/{agent}/{id} — one page of the transcript, wrapped for the display. */
export function GET(request: NextRequest, { params }: { params: Promise<{ agent: string; id: string }> }) {
  return respond(request, async () => {
    const { device, settings } = await requireDevice(request);
    const { agent, id } = await sessionParams(params);
    return loadSession(device, settings, agent, id, viewport(request));
  });
}
