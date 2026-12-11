import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { API_KEY_PROVIDERS, isApiKeyProvider } from "@/lib/api-keys/providers";
import { sitedocsClient, SITEDOCS_DEFAULT_BASE_URL } from "@/lib/sitedocs/client";
import { z } from "zod";

const testSchema = z.object({
  provider: z.string(),
  // Optional unsaved field values take precedence over stored config.
  values: z.record(z.string(), z.string()).optional(),
});

async function storedFields(provider: string): Promise<Record<string, string>> {
  if (!adminDb) return {};
  const [secretSnap, settingsSnap] = await Promise.all([
    adminDb.collection("platformSecrets").doc(provider).get(),
    adminDb.collection("platformSettings").doc("global").get(),
  ]);
  const secret = (secretSnap.data() || {}) as Record<string, string>;
  const cfg = ((settingsSnap.data() || {}) as Record<string, Record<string, string>>)[provider] || {};
  return { ...cfg, ...secret };
}

async function testJamf(v: Record<string, string>): Promise<string> {
  if (!v.baseUrl || !v.clientId || !v.clientSecret) {
    throw new Error("JamF requires baseUrl, clientId and clientSecret");
  }
  const res = await fetch(`${v.baseUrl.replace(/\/+$/, "")}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: v.clientId,
      client_secret: v.clientSecret,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`JamF token request failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as { access_token?: string };
  return data.access_token ? "OAuth token acquired" : "No access_token in response";
}

async function testNinjaOne(v: Record<string, string>): Promise<string> {
  const baseUrl = (v.baseUrl || "https://app.ninjarmm.com").replace(/\/+$/, "");
  if (!v.clientId || !v.clientSecret) {
    throw new Error("NinjaOne requires clientId and clientSecret");
  }
  const res = await fetch(`${baseUrl}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: v.clientId,
      client_secret: v.clientSecret,
      scope: "monitoring management control",
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`NinjaOne token request failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as { access_token?: string };
  return data.access_token ? "OAuth token acquired" : "No access_token in response";
}

async function testSiteDocs(v: Record<string, string>): Promise<string> {
  if (!v.apiKey) throw new Error("SiteDocs requires an API key");
  const account = await sitedocsClient.account({
    apiKey: v.apiKey,
    baseUrl: (v.baseUrl || SITEDOCS_DEFAULT_BASE_URL).replace(/\/+$/, ""),
  });
  return `Connected: ${JSON.stringify(account).slice(0, 150)}`;
}

const TESTERS: Record<string, (v: Record<string, string>) => Promise<string>> = {
  jamf: testJamf,
  ninjaone: testNinjaOne,
  sitedocs: testSiteDocs,
};

/** POST — verify a provider's credentials against its API (admin). */
export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request);
    const parsed = testSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success || !isApiKeyProvider(parsed.data.provider)) {
      return NextResponse.json({ error: "Invalid provider" }, { status: 400 });
    }
    const { provider, values = {} } = parsed.data;
    if (!API_KEY_PROVIDERS[provider]) {
      return NextResponse.json({ error: "Unknown provider" }, { status: 400 });
    }

    const stored = await storedFields(provider);
    const merged = { ...stored };
    for (const [k, v] of Object.entries(values)) {
      if (v.trim()) merged[k] = v.trim();
    }

    try {
      const detail = await TESTERS[provider](merged);
      if (adminDb) {
        await adminDb.collection("platformSettings").doc("global").set(
          { [provider]: { lastConnectionStatus: "ok", lastTestedAt: new Date().toISOString() } },
          { merge: true },
        );
      }
      return NextResponse.json({ ok: true, detail });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Connection failed";
      if (adminDb) {
        await adminDb.collection("platformSettings").doc("global").set(
          { [provider]: { lastConnectionStatus: "error", lastError: message, lastTestedAt: new Date().toISOString() } },
          { merge: true },
        );
      }
      return NextResponse.json({ ok: false, error: message }, { status: 502 });
    }
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    return NextResponse.json({ error: "Test failed" }, { status: 500 });
  }
}
