import type { NextRequest } from "next/server";
import { preflight, respond } from "@/lib/wearables/http";
import { loadFeed } from "@/lib/wearables/service";
import { requireDevice } from "@/lib/wearables/store";

export const OPTIONS = preflight;

/** GET /api/wearables/v1/feed — alerts plus recent Devin sessions and Hermes runs. */
export function GET(request: NextRequest) {
  return respond(request, async () => {
    const { device, settings } = await requireDevice(request);
    return loadFeed(device, settings);
  });
}
