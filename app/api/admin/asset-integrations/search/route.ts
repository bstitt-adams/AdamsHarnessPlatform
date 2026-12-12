import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS, type AssetProvider, type AssetExternalLinkDoc, type TeamMemberDoc, type UserAssetDoc } from "@/lib/schema";
import { resolveAssetIntegrationConfig } from "@/lib/asset-integrations/config";
import { listRemoteAssets } from "@/lib/asset-integrations/sync";
import { matchRemoteOwner } from "@/lib/asset-integrations/member-match";
import { normalizeKey } from "@/lib/asset-integrations/mapper";
import { errorPayload } from "@/lib/asset-integrations/errors";

/**
 * GET /api/admin/asset-integrations/search?provider=jamf|ninjaOne&q=...
 *
 * Searches remote MDM inventory (Jamf computers/mobile, NinjaOne devices),
 * joined against local link state + teamMember owner matching. Results include
 * per-row member match status: linked | matched (exact email) | suggested
 * (fuzzy candidates) | unmatched.
 */
export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });

    const provider = request.nextUrl.searchParams.get("provider") as AssetProvider | null;
    const q = (request.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase();
    if (provider !== "jamf" && provider !== "ninjaOne")
      return NextResponse.json({ error: "provider must be jamf or ninjaOne" }, { status: 400 });

    const config = await resolveAssetIntegrationConfig();
    const remotes = await listRemoteAssets(provider, config, 8);

    const [linksSnap, assetsSnap, membersSnap] = await Promise.all([
      adminDb.collection(COLLECTIONS.ASSET_EXTERNAL_LINKS).get(),
      adminDb.collection(COLLECTIONS.USER_ASSETS).get(),
      adminDb.collection(COLLECTIONS.TEAM_MEMBERS).get(),
    ]);
    const links = linksSnap.docs.map((d) => d.data() as AssetExternalLinkDoc);
    const linkByRemote = new Map(
      links.filter((l) => l.provider === provider).map((l) => [`${l.remoteType}:${l.remoteId}`, l]),
    );
    const assetById = new Map(
      assetsSnap.docs.map((d) => [d.id, { ...(d.data() as UserAssetDoc), id: d.id }]),
    );
    const members = membersSnap.docs.map((d) => ({ ...(d.data() as TeamMemberDoc), id: d.id }));
    const memberById = new Map(members.map((m) => [m.id, m]));

    const hits = remotes
      .filter((r) => {
        if (!q) return true;
        const hay = [
          r.displayName, r.serialNumber, r.assetTag, r.manufacturer, r.model,
          r.ownerName, r.ownerEmail, r.remoteId,
        ].map((v) => normalizeKey(String(v ?? "")).toLowerCase());
        return hay.some((h) => h.includes(q));
      })
      .slice(0, 100)
      .map((r) => {
        const link = linkByRemote.get(`${r.remoteType}:${r.remoteId}`);
        const linkedAsset = link?.assetId ? assetById.get(link.assetId) : undefined;

        const match = matchRemoteOwner(r, members, 3);
        // Member already linked to this provider identity?
        const linkedMember = members.find((m) => {
          const ri = m.remoteIdentities?.[provider];
          return ri && (r.ownerUid && ri.ownerUid === r.ownerUid || r.ownerEmail && ri.ownerEmail?.toLowerCase() === r.ownerEmail.toLowerCase());
        });

        return {
          remote: {
            remoteType: r.remoteType,
            remoteId: r.remoteId,
            displayName: r.displayName,
            serialNumber: r.serialNumber,
            assetTag: r.assetTag,
            manufacturer: r.manufacturer,
            model: r.model,
            status: r.status,
            approvalStatus: r.approvalStatus,
            ownerUid: r.ownerUid,
            ownerName: r.ownerName,
            ownerEmail: r.ownerEmail,
            lastContact: r.lastContact,
          },
          assetLink: linkedAsset
            ? { assetId: linkedAsset.id, assetName: linkedAsset.assetName, status: link!.status }
            : null,
          member: linkedMember
            ? { status: "linked" as const, memberId: linkedMember.id, name: `${linkedMember.firstName} ${linkedMember.lastName}`.trim(), email: linkedMember.emailPrimary }
            : match.matched
              ? { status: "matched" as const, memberId: match.matched.memberId, name: match.matched.name, email: match.matched.email }
              : match.candidates.length
                ? { status: "suggested" as const, candidates: match.candidates }
                : { status: "unmatched" as const },
        };
      });

    return NextResponse.json({ ok: true, provider, total: remotes.length, results: hits });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    const payload = errorPayload(e, "jamf", "read");
    return NextResponse.json({ error: payload.error, remediation: payload.remediation }, { status: 502 });
  }
}

export const dynamic = "force-dynamic";
