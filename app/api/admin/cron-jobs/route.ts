import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS } from "@/lib/schema";
import { z } from "zod";
import { Timestamp } from "firebase-admin/firestore";

const jobSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]+$/, "lowercase letters, digits and dashes only"),
  name: z.string().min(1),
  description: z.string().optional(),
  endpoint: z.string().startsWith("/"),
  intervalMinutes: z.number().int().min(5).max(60 * 24 * 30),
});

/** GET — list all registered jobs (admin). */
export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });
    const [jobsSnap, runsSnap] = await Promise.all([
      adminDb.collection(COLLECTIONS.CRON_JOBS).get(),
      adminDb.collection(COLLECTIONS.SYNC_RUNS).orderBy("startedAt", "desc").limit(30).get(),
    ]);
    const jobs = jobsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const runs = runsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    return NextResponse.json({ jobs, runs });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    return NextResponse.json({ error: "Failed to load cron jobs" }, { status: 500 });
  }
}

/** POST — register a new job (admin). */
export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });
    const parsed = jobSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "Invalid job definition" }, { status: 400 });
    const ref = adminDb.collection(COLLECTIONS.CRON_JOBS).doc(parsed.data.key);
    if ((await ref.get()).exists) {
      return NextResponse.json({ error: "A job with that key already exists" }, { status: 409 });
    }
    await ref.set({
      id: ref.id,
      ...parsed.data,
      enabled: true,
      runningSince: null,
      nextRunAt: null,
      lastRunAt: null,
      lastStatus: null,
      lastError: "",
      lastRunSummary: "",
      runCount: 0,
      consecutiveFailures: 0,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    return NextResponse.json({ id: ref.id }, { status: 201 });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    return NextResponse.json({ error: "Failed to create cron job" }, { status: 500 });
  }
}
