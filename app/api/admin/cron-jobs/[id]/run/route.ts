import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS, type CronJobDoc } from "@/lib/schema";
import { runCronJob } from "@/lib/cron/runner";

/** POST — run a job immediately (admin). */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });
    const { id } = await params;
    const ref = adminDb.collection(COLLECTIONS.CRON_JOBS).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: "Job not found" }, { status: 404 });

    const job = { ...(snap.data() as CronJobDoc), id: snap.id, ref };
    const result = await runCronJob(job, request.nextUrl.origin, `admin:${actor.uid}`);
    return NextResponse.json(result, { status: result.status === "error" ? 502 : 200 });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    return NextResponse.json({ error: "Failed to run cron job" }, { status: 500 });
  }
}
