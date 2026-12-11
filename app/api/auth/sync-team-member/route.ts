import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { entraEnabled, verifyEntraToken } from "@/lib/auth/entra";
import { COLLECTIONS } from "@/lib/schema";

function bearerToken(request: NextRequest): string | null {
  const match = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i);
  return match?.[1] || null;
}

export async function POST(request: NextRequest) {
  try {
    if (!adminDb) {
      return NextResponse.json({ error: "Authentication service unavailable" }, { status: 503 });
    }
    const token = bearerToken(request);
    if (!token) return NextResponse.json({ error: "Missing authorization" }, { status: 401 });

    // Dual-auth: Firebase ID token first, then Entra id_token.
    let uid = "";
    let email = "";
    let entraOid: string | null = null;
    try {
      const decoded = await adminAuth!.verifyIdToken(token);
      uid = decoded.uid;
      email = typeof decoded.email === "string" ? decoded.email.toLowerCase() : "";
    } catch {
      if (!entraEnabled()) {
        return NextResponse.json({ error: "Invalid or expired token" }, { status: 401 });
      }
      try {
        const entra = await verifyEntraToken(token);
        uid = entra.oid;
        entraOid = entra.oid;
        email = entra.email.toLowerCase();
      } catch {
        return NextResponse.json({ error: "Invalid or expired token" }, { status: 401 });
      }
    }

    const teamMembers = adminDb.collection(COLLECTIONS.TEAM_MEMBERS);

    let snapshot;
    if (entraOid) {
      snapshot = await teamMembers.where("entraOid", "==", entraOid).limit(1).get();
    } else {
      snapshot = await teamMembers.where("firebaseUid", "==", uid).limit(1).get();
      if (snapshot.empty) snapshot = await teamMembers.where("authUid", "==", uid).limit(1).get();
    }
    if (snapshot.empty && email) snapshot = await teamMembers.where("emailPrimary", "==", email).limit(1).get();
    if (snapshot.empty && email) snapshot = await teamMembers.where("emailSecondary", "==", email).limit(1).get();
    if (snapshot.empty) {
      return NextResponse.json({ linked: false, role: "client" });
    }

    const teamMemberDoc = snapshot.docs[0];
    const teamMember = teamMemberDoc.data();
    const role = typeof teamMember.role === "string" ? teamMember.role : "client";

    // Backfill identity keys on first sign-in (either provider).
    const memberPatch: Record<string, unknown> = { updatedAt: new Date() };
    if (entraOid && teamMember.entraOid !== entraOid) memberPatch.entraOid = entraOid;
    if (!entraOid && teamMember.firebaseUid !== uid) memberPatch.firebaseUid = uid;
    const userDoc: Record<string, unknown> = {
      id: uid,
      email,
      role,
      teamMemberId: teamMemberDoc.id,
      isSuperAdmin: role === "superadmin",
      updatedAt: new Date(),
    };
    if (entraOid) userDoc.entraOid = entraOid;

    await Promise.all([
      teamMemberDoc.ref.set(memberPatch, { merge: true }),
      adminDb.collection(COLLECTIONS.USERS).doc(uid).set(userDoc, { merge: true }),
    ]);

    return NextResponse.json({ linked: true, role, teamMemberId: teamMemberDoc.id });
  } catch (error) {
    console.error("Team Member role sync error:", error);
    return NextResponse.json({ error: "Unable to synchronize Team Member role" }, { status: 500 });
  }
}
