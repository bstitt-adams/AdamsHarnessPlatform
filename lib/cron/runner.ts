/**
 * Shared cron-job executor used by /api/cron/dispatch and Run-now.
 * Serializes per job via a runningSince lock, calls the job's endpoint on the
 * same origin with the CRON_SECRET bearer, and records a syncRuns entry.
 */
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS, type CronJobDoc } from "@/lib/schema";
import { Timestamp } from "@/lib/db/admin-shim";

const STALE_LOCK_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8 * 60 * 1000;

export interface RunResult {
  job: string;
  status: "success" | "error" | "skipped";
  reason?: string;
  httpStatus?: number;
}

export async function runCronJob(
  job: CronJobDoc & { ref: FirebaseFirestore.DocumentReference },
  origin: string,
  triggeredBy: string,
): Promise<RunResult> {
  if (!adminDb) return { job: job.key, status: "error", reason: "db unavailable" };
  const secret = process.env.CRON_SECRET;
  if (!secret) return { job: job.key, status: "error", reason: "CRON_SECRET unset" };

  const now = Timestamp.now();
  const lockedAt = job.runningSince?.toMillis() ?? 0;
  if (lockedAt && now.toMillis() - lockedAt < STALE_LOCK_MS) {
    return { job: job.key, status: "skipped", reason: "already running" };
  }

  await job.ref.update({ runningSince: now, updatedAt: now });
  const runRef = adminDb.collection(COLLECTIONS.SYNC_RUNS).doc();
  await runRef.set({
    id: runRef.id,
    job: job.key,
    startedAt: now,
    status: "running",
    triggeredBy,
  });

  let result: RunResult;
  try {
    // Job endpoints live in this same process; loopback is reachable even when
    // the public ingress FQDN isn't (egress restrictions, odd Host headers).
    const base = process.env.CRON_INTERNAL_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
    const res = await fetch(`${base}${job.endpoint}`, {
      headers: { authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    const body = await res.json().catch(() => ({}));
    const summary = body?.error || JSON.stringify(body).slice(0, 500);
    result = {
      job: job.key,
      status: res.ok ? "success" : "error",
      reason: res.ok ? undefined : summary,
      httpStatus: res.status,
    };
    await runRef.update({
      finishedAt: Timestamp.now(),
      status: result.status,
      httpStatus: res.status,
      summary,
    });
  } catch (err) {
    result = {
      job: job.key,
      status: "error",
      reason: err instanceof Error ? err.message : "fetch failed",
    };
    await runRef.update({
      finishedAt: Timestamp.now(),
      status: "error",
      summary: result.reason,
    });
  }

  const failed = result.status === "error";
  await job.ref.update({
    runningSince: null,
    lastRunAt: Timestamp.now(),
    lastStatus: result.status,
    lastError: result.reason || "",
    lastRunSummary: result.reason || "",
    nextRunAt: Timestamp.fromMillis(now.toMillis() + job.intervalMinutes * 60_000),
    runCount: (job.runCount || 0) + 1,
    consecutiveFailures: failed ? (job.consecutiveFailures || 0) + 1 : 0,
    updatedAt: Timestamp.now(),
  });
  return result;
}

/** Load enabled jobs whose nextRunAt has passed (or that have never run). */
export async function dueJobs(): Promise<(CronJobDoc & { ref: FirebaseFirestore.DocumentReference })[]> {
  if (!adminDb) return [];
  const snap = await adminDb
    .collection(COLLECTIONS.CRON_JOBS)
    .where("enabled", "==", true)
    .get();
  const now = Timestamp.now().toMillis();
  return snap.docs
    .map((d) => ({ ...(d.data() as CronJobDoc), id: d.id, ref: d.ref }))
    .filter((j) => {
      if (!j.lastRunAt) return true;
      if (!j.nextRunAt) return true;
      return j.nextRunAt.toMillis() <= now;
    })
    .sort((a, b) => (a.nextRunAt?.toMillis() ?? 0) - (b.nextRunAt?.toMillis() ?? 0));
}
