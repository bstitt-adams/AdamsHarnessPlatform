import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ApiAuthError, authErrorResponse, requireUser } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { httpErrorResponse } from "@/lib/adams-harness/server-store";
import { COLLECTIONS } from "@/lib/schema";

/**
 * GET/PATCH /api/me/receipt-sync — the signed-in member's receipt-import
 * preferences. `receiptSyncEnabled` opts the mailbox into the cron import;
 * `receiptShareWith` (teamMemberIds) grants those members visibility.
 */
async function memberRef(actor: { teamMemberId?: string; email: string }) {
  const col = adminDb!.collection(COLLECTIONS.TEAM_MEMBERS);
  if (actor.teamMemberId) {
    const snap = await col.doc(actor.teamMemberId).get();
    if (snap.exists) return snap.ref;
  }
  if (actor.email) {
    const byEmail = await col.where("emailPrimary", "==", actor.email).limit(1).get();
    if (!byEmail.empty) return byEmail.docs[0].ref;
  }
  return null;
}

async function resolveShares(ids: string[]) {
  const col = adminDb!.collection(COLLECTIONS.TEAM_MEMBERS);
  const out: { id: string; name: string }[] = [];
  await Promise.all(
    ids.map(async (id) => {
      const snap = await col.doc(id).get();
      if (!snap.exists) return;
      const v = snap.data() as { firstName?: string; lastName?: string };
      out.push({ id, name: `${v.firstName || ""} ${v.lastName || ""}`.trim() || id });
    }),
  );
  return out;
}

export async function GET(request: NextRequest) {
  try {
    const actor = await requireUser(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });
    const ref = await memberRef(actor);
    if (!ref) return NextResponse.json({ error: "No team member record found" }, { status: 404 });
    const snap = await ref.get();
    const v = snap.data() as { receiptSyncEnabled?: boolean; receiptShareWith?: string[] };
    const shareWith = Array.isArray(v.receiptShareWith) ? v.receiptShareWith : [];
    return NextResponse.json({
      receiptSyncEnabled: v.receiptSyncEnabled === true,
      receiptShareWith: shareWith,
      shareWithMembers: await resolveShares(shareWith),
    });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    const http = httpErrorResponse(error);
    if (http) return http;
    console.error("receipt-sync GET error:", error);
    return NextResponse.json({ error: "Unable to load receipt settings" }, { status: 500 });
  }
}

const patchInput = z.strictObject({
  receiptSyncEnabled: z.boolean().optional(),
  receiptShareWith: z.array(z.string().trim().min(1)).max(50).optional(),
});

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireUser(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });
    const ref = await memberRef(actor);
    if (!ref) return NextResponse.json({ error: "No team member record found" }, { status: 404 });
    const parsed = patchInput.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid settings" }, { status: 400 });
    }
    const update: Record<string, unknown> = {};
    if (parsed.data.receiptSyncEnabled !== undefined) {
      update.receiptSyncEnabled = parsed.data.receiptSyncEnabled;
    }
    if (parsed.data.receiptShareWith !== undefined) {
      update.receiptShareWith = [...new Set(parsed.data.receiptShareWith)];
    }
    if (Object.keys(update).length) await ref.update(update);
    const fresh = await ref.get();
    const v = fresh.data() as { receiptSyncEnabled?: boolean; receiptShareWith?: string[] };
    const shareWith = Array.isArray(v.receiptShareWith) ? v.receiptShareWith : [];
    return NextResponse.json({
      receiptSyncEnabled: v.receiptSyncEnabled === true,
      receiptShareWith: shareWith,
      shareWithMembers: await resolveShares(shareWith),
    });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    const http = httpErrorResponse(error);
    if (http) return http;
    console.error("receipt-sync PATCH error:", error);
    return NextResponse.json({ error: "Unable to save receipt settings" }, { status: 500 });
  }
}
