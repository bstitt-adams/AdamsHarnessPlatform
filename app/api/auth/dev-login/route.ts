import { NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebase-admin";

// Development-only login bypass. Hard-disabled in production builds.
// Mints a Firebase custom token so the client gets a REAL authenticated
// session (unlike the sessionStorage demo login, which cannot read Firestore).
export async function POST() {
  if (process.env.NODE_ENV === "production" || process.env.ENABLE_DEV_LOGIN !== "true") {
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
