import type { NextRequest } from "next/server";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { HttpError } from "@/lib/adams-harness/server-store";
import { leadSchema } from "@/lib/business-cards/card-rules";
import { clientIp, respond, slugParam } from "@/lib/business-cards/http";
import { addLead, getActiveCard, publicOrigin } from "@/lib/business-cards/store";
import { sendEmail } from "@/lib/email-service";

const esc = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/**
 * POST /api/public/card/{slug}/lead — a visitor shares their details back.
 * Stored for the card's owner only, who is also told by email.
 */
export function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  return respond("Card lead error", async () => {
    const slug = await slugParam(params);
    if (isRateLimited(`card-lead:${clientIp(request)}`, 5, 10 * 60_000)) {
      throw new HttpError(429, "Too many submissions. Try again later.");
    }
    const raw = await request.text();
    if (raw.length > 4000) throw new HttpError(413, "Too much text");
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new HttpError(400, "Invalid request");
    }
    const parsed = leadSchema.safeParse(json);
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Check the form and try again");
    const card = await getActiveCard(slug);
    const { website, ...lead } = parsed.data;
    // A filled honeypot is a bot. Answer as if it worked so it learns nothing.
    if (website) return { ok: true };

    await addLead(card, lead);
    const rows = [["Name", lead.name], ["Email", lead.email], ["Phone", lead.phone], ["Company", lead.company], ["Note", lead.note]]
      .filter(([, value]) => value);
    const sent = await sendEmail("adams", {
      to: card.email,
      subject: `New contact from your business card: ${lead.name}`,
      text: rows.map(([k, v]) => `${k}: ${v}`).join("\n") + `\n\nAll your contacts: ${publicOrigin(request)}/portal/my-card`,
      html:
        `<p>${esc(lead.name)} shared their details through your digital business card.</p><table cellpadding="4">` +
        rows.map(([k, v]) => `<tr><td><b>${k}</b></td><td>${esc(v)}</td></tr>`).join("") +
        `</table><p><a href="${publicOrigin(request)}/portal/my-card">See all your contacts</a></p>`,
      ...(lead.email ? { replyTo: lead.email } : {}),
    });
    // The contact is saved either way; the email is a convenience.
    if (!sent.success) console.error("Business card lead email failed", { cardId: card.id });
    return { ok: true };
  });
}
