/**
 * Fetch the 2026 NEW HIRES workbook from OneDrive/SharePoint via Microsoft
 * Graph app-only auth (client credentials — same GRAPH_* envs as the receipt
 * import). Requires Files.Read.All admin consent on the app registration.
 *
 * Resolution order:
 *   1. NEW_HIRES_SHARE_URL — a SharePoint "share link" → /shares/u!<b64url>/driveItem
 *   2. NEW_HIRES_DRIVE_ITEM — "driveId:itemId" direct reference
 */
import { graphAppToken } from "@/lib/graph/app-token";

const b64url = (s: string) =>
  Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function fetchWorkbook(): Promise<Buffer> {
  const token = await graphAppToken();
  const headers = { Authorization: `Bearer ${token}` };

  let contentUrl: string | null = null;
  const shareUrl = process.env.NEW_HIRES_SHARE_URL;
  const driveItem = process.env.NEW_HIRES_DRIVE_ITEM; // "driveId:itemId"

  if (shareUrl) {
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/shares/u!${b64url(shareUrl)}/driveItem?$select=id,parentReference`,
      { headers },
    );
    const j = (await res.json()) as {
      id?: string;
      parentReference?: { driveId?: string };
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(`Share link resolution failed (${res.status}): ${j.error?.message ?? "check Files.Read.All consent"}`);
    contentUrl = `https://graph.microsoft.com/v1.0/drives/${j.parentReference?.driveId}/items/${j.id}/content`;
  } else if (driveItem) {
    const [driveId, itemId] = driveItem.split(":");
    contentUrl = `https://graph.microsoft.com/v1.0/drives/${driveId}/items/${itemId}/content`;
  } else {
    throw new Error("NEW_HIRES_SHARE_URL or NEW_HIRES_DRIVE_ITEM not configured");
  }

  const res = await fetch(contentUrl, { headers, redirect: "follow" });
  if (!res.ok) throw new Error(`Workbook download failed: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
