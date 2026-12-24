import type { NextRequest } from "next/server";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { HttpError } from "@/lib/adams-harness/server-store";
import { preflight, readJson, respond } from "@/lib/wearables/http";
import { pairSchema } from "@/lib/wearables/policy";
import { clientIp, redeemPairing } from "@/lib/wearables/store";

export const OPTIONS = preflight;

/** POST /api/wearables/v1/pair — exchange a one-time code for a device token. */
export function POST(request: NextRequest) {
  return respond(request, async () => {
    // Unauthenticated by nature, so guessing is throttled per client address.
    if (isRateLimited(`wearable-pair:${clientIp(request)}`, 5, 60_000)) {
      throw new HttpError(429, "Too many pairing attempts");
    }
    const { token, device } = await redeemPairing(await readJson(request, pairSchema));
    return { token, name: device.name, expiresAtMs: device.expiresAtMs };
  });
}
