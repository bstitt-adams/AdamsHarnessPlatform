import type { NextRequest } from "next/server";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { HttpError } from "@/lib/adams-harness/server-store";
import { buildVCard, toPublicCard } from "@/lib/business-cards/card-rules";
import { clientIp, respond, slugParam } from "@/lib/business-cards/http";
import { bump, getActiveCard, publicOrigin } from "@/lib/business-cards/store";

/** GET /api/public/card/{slug}/vcard — a .vcf the phone's address book imports. */
export function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  return respond("Card vCard error", async () => {
    if (isRateLimited(`card-vcf:${clientIp(request)}`, 30, 60_000)) throw new HttpError(429, "Too many requests");
    const card = await getActiveCard(await slugParam(params));
    await bump(card.id, "saves");
    return new Response(buildVCard(toPublicCard(card), `${publicOrigin(request)}/card/${card.id}`), {
      headers: {
        "Content-Type": "text/vcard; charset=utf-8",
        "Content-Disposition": `attachment; filename="${card.id}.vcf"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
