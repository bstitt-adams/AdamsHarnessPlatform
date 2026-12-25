import type { NextRequest } from "next/server";
import { HttpError } from "@/lib/adams-harness/server-store";
import { requireUser } from "@/lib/auth/server-auth";
import { respond } from "@/lib/business-cards/http";
import { deleteLead, getOwnCard } from "@/lib/business-cards/store";

/** DELETE /api/me/business-card/leads/{id} — remove a contact from your own list. */
export function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return respond("Lead delete error", async () => {
    const actor = await requireUser(request);
    const card = await getOwnCard(actor);
    const { id } = await params;
    if (!card || !/^[A-Za-z0-9_-]{1,200}$/.test(id)) throw new HttpError(404, "Contact not found");
    await deleteLead(card.email, id);
    return { ok: true };
  });
}
