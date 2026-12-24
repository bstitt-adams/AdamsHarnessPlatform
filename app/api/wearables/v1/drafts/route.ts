import type { NextRequest } from "next/server";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { HttpError } from "@/lib/adams-harness/server-store";
import { preflight, readJson, respond, viewport } from "@/lib/wearables/http";
import { draftSchema } from "@/lib/wearables/policy";
import { stageDraft } from "@/lib/wearables/service";
import { requireDevice } from "@/lib/wearables/store";

export const OPTIONS = preflight;

/** POST /api/wearables/v1/drafts — stage a dictated prompt. Nothing starts until it is confirmed. */
export function POST(request: NextRequest) {
  return respond(request, async () => {
    const { device } = await requireDevice(request);
    if (isRateLimited(`wearable-write:${device.id}`, 10, 60_000)) throw new HttpError(429, "Too many requests");
    return stageDraft(device, await readJson(request, draftSchema), viewport(request).cols);
  });
}
