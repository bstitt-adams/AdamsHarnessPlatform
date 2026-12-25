import type { NextRequest } from "next/server";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { clientIp, respond, slugParam } from "@/lib/business-cards/http";
import { bump, getActiveCard } from "@/lib/business-cards/store";

/** POST /api/public/card/{slug}/view — counts a view, at most once a minute per visitor. */
export function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  return respond("Card view error", async () => {
    const slug = await slugParam(params);
    if (!isRateLimited(`card-view:${slug}:${clientIp(request)}`, 1, 60_000)) {
      await bump((await getActiveCard(slug)).id, "views");
    }
    return { ok: true };
  });
}
