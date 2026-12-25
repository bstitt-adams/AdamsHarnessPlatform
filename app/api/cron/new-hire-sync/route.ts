import { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { fetchWorkbook } from "@/lib/new-hires/fetch";
import { syncHires, workbookDigest } from "@/lib/new-hires/sync";
import { syncBusinessCards } from "@/lib/business-cards/store";

/**
 * GET /api/cron/new-hire-sync — Cron Manager entry point.
 *
 * Fetches the 2026 NEW HIRES workbook from OneDrive/SharePoint via Microsoft
 * Graph app-only auth (Files.Read.All on AdamsPlatform-ReceiptImport) and runs
 * the same syncHires pipeline as the manual admin upload.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}`.
 * Config: NEW_HIRES_SHARE_URL (share link) or NEW_HIRES_DRIVE_ITEM (driveId:itemId).
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: "Cron secret not configured." }, { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }
  if (!adminDb) {
    return Response.json({ error: "Database service unavailable" }, { status: 503 });
  }

  try {
    const bytes = await fetchWorkbook();
    const stats = await syncHires(bytes);
    // Same workbook, BC tab: keep digital business cards in step with HR's list.
    // A problem on that tab must not fail the new-hire sync.
    const businessCards = await syncBusinessCards(bytes).catch((e) => ({
      error: e instanceof Error ? e.message : "Business card sync failed",
    }));
    return Response.json({ ok: true, digest: workbookDigest(bytes), stats, businessCards });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Sync failed";
    // A 403 here almost always means Files.Read.All consent hasn't been granted
    return Response.json({ error: msg }, { status: 502 });
  }
}
