import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { syncHires } from "@/lib/new-hires/sync";

/**
 * POST /api/admin/new-hires/sync — manual workbook upload.
 *
 * Multipart form with a `file` field (the 2026 NEW HIRES .xlsx) OR a raw
 * binary body with content-type application/octet-stream. Admin session only.
 */
export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request);

    let bytes: Buffer | null = null;
    const ct = request.headers.get("content-type") ?? "";
    if (ct.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (file instanceof File) bytes = Buffer.from(await file.arrayBuffer());
    } else {
      const buf = await request.arrayBuffer();
      if (buf.byteLength) bytes = Buffer.from(buf);
    }
    if (!bytes) return NextResponse.json({ error: "No .xlsx file provided" }, { status: 400 });
    if (bytes.length > 25 * 1024 * 1024)
      return NextResponse.json({ error: "File too large (25MB max)" }, { status: 413 });

    const stats = await syncHires(bytes);
    return NextResponse.json({ ok: true, stats });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    const msg = e instanceof Error ? e.message : "Sync failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
