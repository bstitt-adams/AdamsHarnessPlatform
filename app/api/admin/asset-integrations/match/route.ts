import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS, type AssetProvider, type TeamMemberDoc } from "@/lib/schema";
import { Timestamp } from "@/lib/db/admin-shim";
import { aiRecommendMembers, matchRemoteOwner, stripDeviceNameDecor } from "@/lib/asset-integrations/member-match";
import type { HermesRemoteRow } from "@/lib/asset-integrations/hermes-remote";

/**
 * POST /api/admin/asset-integrations/match
 *
 * Body carries the remote row returned by the search endpoint — no provider
 * re-fetch (remote data comes through Hermes, which has no per-id getter).
 *
 * { action: "recommend", provider, remote }   → AI-ranked member suggestions
 * { action: "link", provider, remote, teamMemberId } → persist identity link
 * { action: "unlink", provider, teamMemberId } → remove provider identity link
 */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });

    const body = await request.json().catch(() => ({}));
    const { action, provider, remote, teamMemberId } = body as {
      action?: string;
      provider?: AssetProvider;
      remote?: HermesRemoteRow;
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

    if (!remote || (!remote.remoteId && !remote.displayName))
      return NextResponse.json({ error: "remote record required" }, { status: 400 });

    const memberQuery = {
      ownerName: remote.ownerName || (provider === "jamf" ? stripDeviceNameDecor(remote.displayName ?? "") : ""),
      ownerEmail: remote.ownerEmail,
      provider,
      displayName: remote.displayName ?? remote.remoteId,
    };

    if (action === "recommend") {
      const membersSnap = await adminDb.collection(COLLECTIONS.TEAM_MEMBERS).get();
      const members = membersSnap.docs.map((d) => ({ ...(d.data() as TeamMemberDoc), id: d.id }));
      const membersById = new Map(members.map((m) => [m.id, m]));
      const { candidates } = matchRemoteOwner(memberQuery, members, 8);
      const ai = await aiRecommendMembers(memberQuery, candidates, membersById);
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
            ownerName: remote.ownerName ?? (provider === "jamf" ? remote.displayName : undefined),
            ownerEmail: remote.ownerEmail ?? undefined,
            linkedBy: actor.email ?? actor.uid,
            linkedAt: Timestamp.now(),
          },
        },
        updatedAt: Timestamp.now(),
      }, { merge: true });

      // Assign local assets matching this remote record (remoteId or serial)
      let assetsAssigned = 0;
      const linksSnap = await adminDb
        .collection(COLLECTIONS.ASSET_EXTERNAL_LINKS)
        .where("remoteId", "==", remote.remoteId)
        .get();
      const assetIds = new Set(linksSnap.docs.map((d) => d.data().assetId).filter(Boolean));
      if (!assetIds.size && remote.serialNumber) {
        const bySerial = await adminDb
          .collection(COLLECTIONS.USER_ASSETS)
          .where("serialNumber", "==", remote.serialNumber)
          .get();
        bySerial.docs.forEach((d) => assetIds.add(d.id));
      }
      for (const assetId of assetIds) {
        await adminDb.collection(COLLECTIONS.USER_ASSETS).doc(assetId).set({
          assignedToTeamMemberId: member.id,
          assignedToName: name,
          assignedToEmail: member.emailPrimary,
          assignedToUid: member.firebaseUid ?? "",
          assignmentMatchStatus: "matched",
          updatedAt: Timestamp.now(),
        }, { merge: true });
        assetsAssigned++;
      }

      return NextResponse.json({ ok: true, linked: { memberId: member.id, name, provider }, assetsAssigned });
    }

    return NextResponse.json({ error: "action must be recommend | link | unlink" }, { status: 400 });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    const msg = e instanceof Error ? e.message : "Match failed";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
