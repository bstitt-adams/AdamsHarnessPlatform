import { NextRequest } from "next/server";
import { dueJobs, runCronJob } from "@/lib/cron/runner";

/**
 * GET /api/cron/dispatch — Cron Manager tick.
 * Runs every enabled cronJobs entry whose nextRunAt has passed, serialized with
 * a per-job lock. Trigger on a 15-minute cadence (scheduled task / external
 * pinger) with `Authorization: Bearer ${CRON_SECRET}`.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: "Cron secret not configured." }, { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  const origin = request.nextUrl.origin;
  const jobs = await dueJobs();
  const results = [];
  for (const job of jobs) {
    results.push(await runCronJob(job, origin, "dispatch"));
  }
  return Response.json({ checked: jobs.length, results });
}
