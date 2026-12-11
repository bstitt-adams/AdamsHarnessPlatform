import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { API_KEY_PROVIDERS, isApiKeyProvider } from "@/lib/api-keys/providers";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";

const saveSchema = z.object({
  provider: z.string(),
  values: z.record(z.string(), z.string()),
});

/**
 * GET — per-provider config for the Settings UI: non-secret field values plus
 * `hasSecret` flags. Secret values are never returned.
 */
export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });

    const settingsSnap = await adminDb.collection("platformSettings").doc("global").get();
    const settings = (settingsSnap.data() || {}) as Record<string, Record<string, unknown>>;

    const result: Record<string, { values: Record<string, string>; stored: Record<string, boolean> }> = {};
    for (const [provider, def] of Object.entries(API_KEY_PROVIDERS)) {
      const secretSnap = await adminDb.collection("platformSecrets").doc(provider).get();
      const secret = (secretSnap.data() || {}) as Record<string, string>;
      const cfg = settings[provider] || {};
      result[provider] = {
        values: {},
        stored: {},
      };
      for (const f of def.fields) {
        if (f.secret) {
          result[provider].stored[f.key] = Boolean(secret[f.key]);
        } else {
          result[provider].values[f.key] = (cfg[f.key] as string) || (secret[f.key] as string) || "";
        }
      }
    }
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    return NextResponse.json({ error: "Failed to load API keys" }, { status: 500 });
  }
}

/**
 * POST — save a provider's fields. Secret fields → platformSecrets/{provider};
 * non-secret fields → platformSettings/global.{provider}. Empty secret values
 * leave the stored secret untouched.
 */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });

    const parsed = saveSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success || !isApiKeyProvider(parsed.data.provider)) {
      return NextResponse.json({ error: "Invalid provider" }, { status: 400 });
    }
    const { provider, values } = parsed.data;
    const def = API_KEY_PROVIDERS[provider];

    const secrets: Record<string, string> = {};
    const config: Record<string, string> = {};
    for (const f of def.fields) {
      const v = (values[f.key] || "").trim();
      if (f.secret) {
        if (v) secrets[f.key] = v;
      } else {
        config[f.key] = v;
      }
    }

    const batch = adminDb.batch();
    if (Object.keys(secrets).length > 0) {
      batch.set(
        adminDb.collection("platformSecrets").doc(provider),
        { ...secrets, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid },
        { merge: true },
      );
    }
    batch.set(
      adminDb.collection("platformSettings").doc("global"),
      { [provider]: { ...config, updatedAt: FieldValue.serverTimestamp() } },
      { merge: true },
    );
    await batch.commit();
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    return NextResponse.json({ error: "Failed to save API keys" }, { status: 500 });
  }
}
