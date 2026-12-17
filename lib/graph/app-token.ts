/**
 * Microsoft Graph app-only (client credentials) access token.
 * Shared by the new-hires workbook fetch and the Entra directory sync —
 * same GRAPH_* envs as the receipt import (AdamsPlatform-ReceiptImport app).
 */
export async function graphAppToken(): Promise<string> {
  const { GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET } = process.env;
  if (!GRAPH_TENANT_ID || !GRAPH_CLIENT_ID || !GRAPH_CLIENT_SECRET)
    throw new Error("Graph credentials not configured (GRAPH_TENANT_ID/CLIENT_ID/CLIENT_SECRET)");
  const res = await fetch(
    `https://login.microsoftonline.com/${GRAPH_TENANT_ID}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: GRAPH_CLIENT_ID,
        client_secret: GRAPH_CLIENT_SECRET,
        scope: "https://graph.microsoft.com/.default",
        grant_type: "client_credentials",
      }),
    },
  );
  const j = (await res.json()) as { access_token?: string; error_description?: string };
  if (!j.access_token) throw new Error(`Graph token failed: ${j.error_description ?? res.status}`);
  return j.access_token;
}
