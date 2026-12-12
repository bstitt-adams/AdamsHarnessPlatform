import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireAdmin } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { COLLECTIONS, type AssetProvider, type AssetExternalLinkDoc, type TeamMemberDoc, type UserAssetDoc } from "@/lib/schema";
import { searchRemoteViaHermes, type HermesRemoteRow } from "@/lib/asset-integrations/hermes-remote";
import { matchRemoteOwner, stripDeviceNameDecor } from "@/lib/asset-integrations/member-match";

/**
 * GET /api/admin/asset-integrations/search?provider=jamf|ninjaOne&q=...
 *
 * Searches live MDM inventory THROUGH HERMES — the agent holds the working
 * Jamf Pro / NinjaOne integrations, so no direct OAuth config is needed on
 * this platform. Results are joined against local link state + teamMember
 * owner matching (exact email → fuzzy-name candidates).
 */
export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request);
    if (!adminDb) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });

    const provider = request.nextUrl.searchParams.get("provider") as AssetProvider | null;
    const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
    if (provider !== "jamf" && provider !== "ninjaOne")
      return NextResponse.json({ error: "provider must be jamf or ninjaOne" }, { status: 400 });

    const { rows, total, error } = await searchRemoteViaHermes(provider, q);
    if (error && !rows.length) return NextResponse.json({ error, provider }, { status: 502 });

    const [linksSnap, assetsSnap, membersSnap] = await Promise.all([
      adminDb.collection(COLLECTIONS.ASSET_EXTERNAL_LINKS).get(),
      adminDb.collection(COLLECTIONS.USER_ASSETS).get(),
      adminDb.collection(COLLECTIONS.TEAM_MEMBERS).get(),
    ]);
    const links = linksSnap.docs.map((d) => d.data() as AssetExternalLinkDoc);
    const linkByRemote = new Map(
      links.filter((l) => l.provider === provider).map((l) => [String(l.remoteId), l]),
    );
    const assetById = new Map(
      assetsSnap.docs.map((d) => [d.id, { ...(d.data() as UserAssetDoc), id: d.id }]),
    );
    const members = membersSnap.docs.map((d) => ({ ...(d.data() as TeamMemberDoc), id: d.id }));
    // serial-keyed lookup for asset links the agent's remoteId may not share
    const assetBySerial = new Map(
      assetsSnap.docs
        .map((d) => ({ ...(d.data() as UserAssetDoc), id: d.id }))
        .filter((a) => a.serialNumber)
        .map((a) => [String(a.serialNumber).toLowerCase(), a]),
    );

    const hits = rows.map((r: HermesRemoteRow) => {
      const link = linkByRemote.get(r.remoteId) ?? linkByRemote.get(r.displayName);
      const linkedAsset =
        (link?.assetId ? assetById.get(link.assetId) : undefined) ??
        (r.serialNumber ? assetBySerial.get(r.serialNumber.toLowerCase()) : undefined);

      // Jamf mobile device names often ARE the person's name ("Elias Camargo")
      // while ownerName is empty — fall back to displayName as match subject.
      const match = matchRemoteOwner(
        { ownerName: r.ownerName || (provider === "jamf" ? stripDeviceNameDecor(r.displayName) : ""), ownerEmail: r.ownerEmail },
        members,
        3,
      );
      const linkedMember = members.find((m) => {
        const ri = m.remoteIdentities?.[provider];
        return ri && (
          (r.ownerUid && ri.ownerUid === r.ownerUid) ||
          (r.ownerEmail && ri.ownerEmail?.toLowerCase() === r.ownerEmail.toLowerCase()) ||
          (r.ownerName && ri.ownerName?.toLowerCase() === r.ownerName.toLowerCase())
        );
      });

      return {
        remote: r,
        assetLink: linkedAsset ? { assetId: linkedAsset.id, assetName: linkedAsset.assetName, status: link?.status ?? "matched" } : null,
        member: linkedMember
          ? { status: "linked" as const, memberId: linkedMember.id, name: `${linkedMember.firstName} ${linkedMember.lastName}`.trim(), email: linkedMember.emailPrimary }
          : match.matched
            ? { status: "matched" as const, memberId: match.matched.memberId, name: match.matched.name, email: match.matched.email }
            : match.candidates.length
              ? { status: "suggested" as const, candidates: match.candidates }
              : { status: "unmatched" as const },
      };
    });

    return NextResponse.json({ ok: true, provider, total: total ?? rows.length, results: hits, ...(error ? { warning: error } : {}) });
  } catch (e) {
    if (e instanceof ApiAuthError) return authErrorResponse(e);
    const msg = e instanceof Error ? e.message : "Search failed";
    return NextResponse.json({ error: `Hermes MDM search failed: ${msg}` }, { status: 502 });
  }
}

export const dynamic = "force-dynamic";
