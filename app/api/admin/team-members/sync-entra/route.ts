import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS } from "@/lib/schema";
import { syncEntra } from "@/lib/entra/sync";

/** GET /api/admin/team-members/sync-entra — last syncRun for the entra-sync job. */
export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    const snap = await adminDb
      .collection(COLLECTIONS.SYNC_RUNS)
      .where("job", "==", "entra-sync")
      .orderBy("finishedAt", "desc")
      .limit(1)
      .get();
    const run = snap.docs[0]?.data() ?? null;
    return NextResponse.json({ ok: true, lastRun: run ? { ...run, id: snap.docs[0].id } : null });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}

/**
 * POST /api/admin/team-members/sync-entra — pull the Entra directory into
 * teamMembers. `?dryRun=1` computes stats without writing. Admin session only.
 * Requires User.Read.All admin consent on the Graph app registration.
 */
export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request);
    const dryRun = request.nextUrl.searchParams.get("dryRun") === "1";
    const stats = await syncEntra({ dryRun });
    return NextResponse.json({ ok: true, dryRun, stats });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    const msg = e instanceof Error ? e.message : "Sync failed";
    // A Graph 401/403 here almost always means User.Read.All consent is missing
    const status = /401|403|consent/i.test(msg) ? 502 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
