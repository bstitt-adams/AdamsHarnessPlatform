import type { NextRequest } from "next/server";
import { HttpError } from "@/lib/adams-harness/server-store";
import { requireAdmin } from "@/lib/auth/server-auth";
import { respond } from "@/lib/business-cards/http";
import { listCards, publicOrigin, syncBusinessCards } from "@/lib/business-cards/store";
import { fetchWorkbook } from "@/lib/new-hires/fetch";

/**
 * GET /api/admin/business-cards — every card with its counters. Admins see how
 * many contacts a card collected, never the contacts themselves.
 */
export function GET(request: NextRequest) {
  return respond("Business cards admin error", async () => {
    await requireAdmin(request);
    const cards = (await listCards()).map(({ photo, ...card }) => ({ ...card, hasPhoto: Boolean(photo) }));
    return { cards, origin: publicOrigin(request) };
  });
}

/** POST /api/admin/business-cards — pull the BC tab now instead of waiting for the scheduled sync. */
export function POST(request: NextRequest) {
  return respond("Business cards sync error", async () => {
    await requireAdmin(request);
    const bytes = await fetchWorkbook().catch((error) => {
      // Almost always missing Files.Read.All consent or an unset share link; the admin needs to see which.
      throw new HttpError(502, error instanceof Error ? error.message : "The workbook could not be downloaded");
    });
    return { stats: await syncBusinessCards(bytes) };
  });
}
