import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS } from "@/lib/schema";
import { Timestamp } from "@/lib/db/admin-shim";

/**
 * POST /api/system/changelog — append-only platform changelog.
 * Machine writers (update-check jobs, deploy scripts) authenticate with
 * `Authorization: Bearer ${CRON_SECRET}` — same trust model as /api/cron/*.
 */
const entrySchema = z.object({
  component: z.string().trim().min(1).max(60),
  environment: z.string().trim().min(1).max(40),
  summary: z.string().trim().min(1).max(1000),
  imageTag: z.string().trim().max(200).optional(),
  upstreamDigest: z.string().trim().max(200).optional(),
  contextHash: z.string().trim().max(200).optional(),
  revision: z.string().trim().max(200).optional(),
  actor: z.string().trim().max(120).optional(),
});

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Cron secret not configured." }, { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  if (!adminDb) {
    return NextResponse.json({ error: "Data store unavailable" }, { status: 503 });
  }

  const parsed = entrySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid changelog entry", issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 400 });
  }
  const e = parsed.data;
  const now = Date.now();
  const doc = {
    component: e.component,
    environment: e.environment,
    summary: e.summary,
    ...(e.imageTag ? { imageTag: e.imageTag } : {}),
    ...(e.upstreamDigest ? { upstreamDigest: e.upstreamDigest } : {}),
    ...(e.contextHash ? { contextHash: e.contextHash } : {}),
    ...(e.revision ? { revision: e.revision } : {}),
    ...(e.actor ? { actor: e.actor } : {}),
    ts: now,
    createdAt: Timestamp.fromMillis(now),
  };
  const ref = await adminDb.collection(COLLECTIONS.SYSTEM_CHANGELOG).add(doc);
  return NextResponse.json({ ok: true, id: ref.id });
}
