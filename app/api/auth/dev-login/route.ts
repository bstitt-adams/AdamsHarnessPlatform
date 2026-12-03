import { NextRequest, NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebase-admin";

// Login bypass minting a REAL Firebase session via custom token.
// Allowed when either:
//   - development build with ENABLE_DEV_LOGIN=true, or
//   - caller supplies ?token= matching the DEV_LOGIN_TOKEN secret
export async function POST(req: NextRequest) {
  const devEnabled = process.env.NODE_ENV !== "production" && process.env.ENABLE_DEV_LOGIN === "true";
  const secret = process.env.DEV_LOGIN_TOKEN || "";
  const provided = req.nextUrl.searchParams.get("token") || req.headers.get("x-dev-token") || "";
  const tokenOk = secret.length >= 16 && provided === secret;

  if (!devEnabled && !tokenOk) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!adminAuth) {
    return NextResponse.json({ error: "Admin SDK not configured" }, { status: 500 });
  }

  const email = process.env.DEV_LOGIN_EMAIL || "jeffreyallen@adams-electric.com";

  try {
    const user = await adminAuth.getUserByEmail(email);
    const customToken = await adminAuth.createCustomToken(user.uid);
    return NextResponse.json({ customToken, email: user.email, uid: user.uid });
  } catch (err: any) {
    if (err?.code === "auth/user-not-found") {
      return NextResponse.json({ error: `No Firebase Auth account for ${email}` }, { status: 404 });
    }
    return NextResponse.json({ error: err?.message || "Dev login failed" }, { status: 500 });
  }
}
