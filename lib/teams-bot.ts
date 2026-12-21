/**
 * Teams bot transport — Bot Framework REST only, no SDK.
 *
 * Outbound auth: client_credentials against the botframework.com tenant for
 * scope https://api.botframework.com/.default (the Azure Bot's app
 * registration). Replies POST to the activity's serviceUrl.
 */
import { createRemoteJWKSet, jwtVerify } from "jose";

export type TeamsPlatformConfig = {
  enabled?: boolean;
  appId?: string;
  tenantId?: string;
  appSecret?: string;
  platformDataEnabled?: boolean;
};

const BF_JWKS = createRemoteJWKSet(new URL("https://login.botframework.com/v1/.well-known/keys"));

/**
 * Validates the Bearer token Bot Framework attaches to each activity POST.
 * Issued by api.botframework.com for this bot's app registration.
 */
export async function verifyBotFrameworkJwt(authHeader: string | null, appId: string): Promise<boolean> {
  if (!authHeader?.startsWith("Bearer ")) return false;
  try {
    await jwtVerify(authHeader.slice(7), BF_JWKS, {
      issuer: "https://api.botframework.com",
      audience: appId,
    });
    return true;
  } catch {
    return false;
  }
}

let cachedToken: { appId: string; value: string; expiresAt: number } | null = null;

/** App token for replying through the Bot Connector serviceUrl. */
export async function getBotToken(appId: string, appSecret: string): Promise<string> {
  if (cachedToken && cachedToken.appId === appId && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.value;
  }
  const res = await fetch("https://login.microsoftonline.com/botframework.com/oauth2/v2.0/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: appId,
      client_secret: appSecret,
      scope: "https://api.botframework.com/.default",
    }),
  });
  const data = (await res.json()) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !data.access_token) throw new Error(`Bot token request failed: ${data.error || res.status}`);
  cachedToken = { appId, value: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return data.access_token;
}

/** Reply to the conversation that produced an activity. */
export async function sendTeamsActivity(
  serviceUrl: string,
  conversationId: string,
  replyToId: string | undefined,
  text: string,
  token: string,
): Promise<void> {
  const base = serviceUrl.replace(/\/+$/, "");
  const url = `${base}/v3/conversations/${encodeURIComponent(conversationId)}/activities${replyToId ? `/${encodeURIComponent(replyToId)}` : ""}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "message", text }),
  });
  if (!res.ok) {
    throw new Error(`Teams reply failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
}
