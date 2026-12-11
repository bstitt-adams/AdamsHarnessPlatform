import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS } from "@/lib/schema";
import { z } from "zod";
import { Timestamp } from "firebase-admin/firestore";

const patchSchema = z.object({
  enabled: z.boolean().optional(),
  intervalMinutes: z.number().int().min(5).max(60 * 24 * 30).optional(),
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  endpoint: z.string().startsWith("/").optional(),
});

/** PATCH — update enable/interval/etc (admin). */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });
    const { id } = await params;
    const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "Invalid update" }, { status: 400 });

    const ref = adminDb.collection(COLLECTIONS.CRON_JOBS).doc(id);
    if (!(await ref.get()).exists) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }
    await ref.update({ ...parsed.data, updatedAt: Timestamp.now() });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    return NextResponse.json({ error: "Failed to update cron job" }, { status: 500 });
  }
}
