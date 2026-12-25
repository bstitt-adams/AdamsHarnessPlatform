import type { NextRequest } from "next/server";
import { HttpError } from "@/lib/adams-harness/server-store";
import { requireUser } from "@/lib/auth/server-auth";
import { personalSchema } from "@/lib/business-cards/card-rules";
import { respond } from "@/lib/business-cards/http";
import { getOwnCard, listLeads, publicOrigin, updatePersonal } from "@/lib/business-cards/store";

/** GET /api/me/business-card — the signed-in employee's card, its link, counters and contacts. */
export function GET(request: NextRequest) {
  return respond("My card load error", async () => {
    const actor = await requireUser(request);
    const card = await getOwnCard(actor);
    if (!card) return { card: null, url: null, leads: [] };
    return { card, url: `${publicOrigin(request)}/card/${card.id}`, leads: await listLeads(card.email) };
  });
}

/** PATCH /api/me/business-card — photo, LinkedIn, bio and links. Company fields come from HR. */
export function PATCH(request: NextRequest) {
  return respond("My card save error", async () => {
    const actor = await requireUser(request);
    const card = await getOwnCard(actor);
    if (!card) throw new HttpError(404, "You do not have a business card yet");
    const raw = await request.text();
    if (raw.length > 400_000) throw new HttpError(413, "Photo is too large");
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new HttpError(400, "Invalid request");
    }
    const parsed = personalSchema.safeParse(json);
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Check the form and try again");
    await updatePersonal(card.id, parsed.data);
    return { card: { ...card, ...parsed.data } };
  });
}
