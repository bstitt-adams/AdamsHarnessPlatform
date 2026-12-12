import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS, type AssetProvider, type AssetRemoteType, type TeamMemberDoc } from "@/lib/schema";
import { Timestamp } from "@/lib/db/admin-shim";
import { resolveAssetIntegrationConfig } from "@/lib/asset-integrations/config";
import { getProviderClient } from "@/lib/asset-integrations/providers";
import { aiRecommendMembers, matchRemoteOwner } from "@/lib/asset-integrations/member-match";
import { errorPayload } from "@/lib/asset-integrations/errors";

/**
 * POST /api/admin/asset-integrations/match
 *
 * { action: "recommend", provider, remoteType, remoteId }
 *   → AI-ranked member recommendations for a remote owner identity
 *     (Hermes-structured rerank over heuristic candidates).
 *
 * { action: "link", provider, remoteType, remoteId, teamMemberId }
 *   → Persist remote owner identity → teamMember link; updates linked
 *     local assets' assignment to the member.
 *
 * { action: "unlink", provider, teamMemberId }
 *   → Remove the provider identity link from the member.
 */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });

    const body = await request.json().catch(() => ({}));
    const { action, provider, remoteType, remoteId, teamMemberId } = body as {
      action?: string;
      provider?: AssetProvider;
      remoteType?: AssetRemoteType;
      remoteId?: string;
      teamMemberId?: string;
    };
    if (provider !== "jamf" && provider !== "ninjaOne")
      return NextResponse.json({ error: "provider must be jamf or ninjaOne" }, { status: 400 });

    if (action === "unlink") {
      if (!teamMemberId) return NextResponse.json({ error: "teamMemberId required" }, { status: 400 });
      const ref = adminDb.collection(COLLECTIONS.TEAM_MEMBERS).doc(teamMemberId);
      const snap = await ref.get();
      if (!snap.exists) return NextResponse.json({ error: "Member not found" }, { status: 404 });
      const ri = { ...((snap.data() as TeamMemberDoc).remoteIdentities ?? {}) };
      delete ri[provider];
      await ref.set({ remoteIdentities: ri, updatedAt: Timestamp.now() }, { merge: true });
      return NextResponse.json({ ok: true });
    }

    if (!remoteType || !remoteId)
      return NextResponse.json({ error: "remoteType and remoteId required" }, { status: 400 });

    const config = await resolveAssetIntegrationConfig();
    const client = getProviderClient(provider, config);
    const remote = await client.getDevice(remoteType, remoteId);

    if (action === "recommend") {
      const membersSnap = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).get();
      const members = membersSnap.docs.map((d) => ({ ...(d.data() as TeamMemberDoc), id: d.id }));
      const membersById = new Map(members.map((m) => [m.id, m]));
      const { candidates } = matchRemoteOwner(remote, members, 8);
      const ai = await aiRecommendMembers(remote, candidates, membersById);
      return NextResponse.json({
        ok: true,
        aiPowered: ai !== null,
        recommendations: ai ?? candidates.map((c) => ({
          memberId: c.memberId, name: c.name, email: c.email,
          confidence: c.confidence === "exact" ? "high" : c.confidence === "strong" ? "medium" : "low",
          reason: c.reason, heuristicScore: c.score,
        })),
      });
    }

    if (action === "link") {
      if (!teamMemberId) return NextResponse.json({ error: "teamMemberId required" }, { status: 400 });
      const ref = adminDb.collection(COLLECTIONS.TEAM_MEMBERS).doc(teamMemberId);
      const snap = await ref.get();
      if (!snap.exists) return NextResponse.json({ error: "Member not found" }, { status: 404 });
      const member = { ...(snap.data() as TeamMemberDoc), id: snap.id };
      const name = `${member.firstName} ${member.lastName}`.trim();

      await ref.set({
        remoteIdentities: {
          ...(member.remoteIdentities ?? {}),
          [provider]: {
            ownerUid: remote.ownerUid ?? undefined,
            ownerName: remote.ownerName ?? undefined,
            ownerEmail: remote.ownerEmail ?? undefined,
            linkedBy: actor.email ?? actor.uid,
            linkedAt: Timestamp.now(),
          },
        },
        updatedAt: Timestamp.now(),
      }, { merge: true });

      // Assign any local assets linked to this remote record to the member
      const linksSnap = await adminDb
        .collection(COLLECTIONS.ASSET_EXTERNAL_LINKS)
        .where("remoteId", "==", remoteId)
        .get();
      let assetsAssigned = 0;
      for (const doc of linksSnap.docs) {
        const link = doc.data();
        if (link.provider !== provider || !link.assetId) continue;
        await adminDb.collection(COLLECTIONS.USER_ASSETS).doc(link.assetId).set({
          assignedToTeamMemberId: member.id,
          assignedToName: name,
          assignedToEmail: member.emailPrimary,
          assignedToUid: member.firebaseUid ?? "",
          assignmentMatchStatus: "matched",
          updatedAt: Timestamp.now(),
        }, { merge: true });
        assetsAssigned++;
      }

      return NextResponse.json({
        ok: true,
        linked: { memberId: member.id, name, provider },
        assetsAssigned,
      });
    }

    return NextResponse.json({ error: "action must be recommend | link | unlink" }, { status: 400 });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    const payload = errorPayload(e, "jamf", "link");
    return NextResponse.json({ error: payload.error, remediation: payload.remediation }, { status: 502 });
  }
}
