import type { NextRequest } from "next/server";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { HttpError } from "@/lib/adams-harness/server-store";
import { toPublicCard } from "@/lib/business-cards/card-rules";
import { clientIp, respond, slugParam } from "@/lib/business-cards/http";
import { getActiveCard } from "@/lib/business-cards/store";

/** GET /api/public/card/{slug} — the public face of a digital business card. */
export function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  return respond("Public card error", async () => {
    if (isRateLimited(`card:${clientIp(request)}`, 120, 60_000)) throw new HttpError(429, "Too many requests");
    return { card: toPublicCard(await getActiveCard(await slugParam(params))) };
  });
}
