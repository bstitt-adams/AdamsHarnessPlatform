import { NextRequest, NextResponse } from "next/server";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { ApiAuthError, authErrorResponse, requireUser } from "@/lib/auth/server-auth";
import { sendEmail } from "@/lib/email-service";
import { adminDb } from "@/lib/firebase-admin";
import { receiptMarker } from "@/lib/receipts/receipt-rules";
import { COLLECTIONS, type UserReceiptDoc } from "@/lib/schema";

const esc = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);

/**
 * POST /api/me/receipts/{id}/email — emails the signed-in owner a copy of
 * their receipt with its attachments. The subject carries a marker the mailbox
 * scanner skips, so the copy is never imported back as a second receipt.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireUser(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });
    if (isRateLimited(`receipt-email:${actor.uid}`, 10, 60_000)) {
      return NextResponse.json({ error: "Too many emails. Try again in a minute." }, { status: 429 });
    }
    const { id } = await params;
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(id)) return NextResponse.json({ error: "Receipt not found" }, { status: 404 });

    const ref = adminDb.collection(COLLECTIONS.USER_RECEIPTS).doc(id);
    const snap = await ref.get();
    const receipt = snap.exists ? ({ id, ...snap.data() } as UserReceiptDoc) : null;
    const email = actor.email.toLowerCase();
    const mine =
      receipt &&
      (receipt.requesterUid === actor.uid ||
        (!!actor.teamMemberId && receipt.requesterTeamMemberId === actor.teamMemberId) ||
        (!!email && (receipt.requesterEmail || "").toLowerCase() === email));
    // Someone else's receipt looks the same as a missing one.
    if (!receipt || !mine) return NextResponse.json({ error: "Receipt not found" }, { status: 404 });

    const to = actor.email || receipt.requesterEmail;
    if (!to) return NextResponse.json({ error: "No email address on your account" }, { status: 400 });

    const rows: [string, string][] = [
      ["Merchant", receipt.merchant],
      ["Amount", usd(receipt.amount)],
      ["Purchase date", receipt.purchaseDate],
      ["Category", receipt.category],
      ["Payment method", receipt.paymentMethod || ""],
      ["Jobsite / project", receipt.jobsite || ""],
      ["Order / PO number", receipt.orderNumber || ""],
      ["Notes", receipt.notes || ""],
    ];
    const filled = rows.filter(([, value]) => value);
    const attachments = (receipt.attachments || []).flatMap((a) => {
      const match = /^data:([^;,]+);base64,(.+)$/.exec(a.dataBase64);
      return match ? [{ filename: a.name, content: Buffer.from(match[2], "base64"), contentType: match[1] }] : [];
    });

    const result = await sendEmail("adams", {
      to,
      subject: `Receipt copy: ${receipt.merchant} ${usd(receipt.amount)} ${receiptMarker(id)}`,
      text: filled.map(([label, value]) => `${label}: ${value}`).join("\n") + "\n\nLogged in Adams Platform > My Orders > Receipts.",
      html:
        `<p>A copy of the receipt you logged in Adams Platform.</p><table cellpadding="4">` +
        filled.map(([label, value]) => `<tr><td><b>${esc(label)}</b></td><td>${esc(value)}</td></tr>`).join("") +
        `</table><p style="color:#666">My Orders &gt; Receipts. This copy is not re-imported by the receipt scanner.</p>`,
      attachments,
      headers: { "X-Adams-Receipt-Id": id },
    });
    if (!result.success) {
      console.error("Receipt email failed", { receiptId: id });
      return NextResponse.json({ error: "The email could not be sent" }, { status: 502 });
    }
    const emailedAt = new Date().toISOString();
    await ref.update({ emailedAt, emailedTo: to });
    return NextResponse.json({ emailedAt, emailedTo: to });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    console.error("Receipt email error:", { errorType: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: "The email could not be sent" }, { status: 500 });
  }
}
