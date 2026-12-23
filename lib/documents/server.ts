import { NextRequest } from "next/server";
import { z } from "zod";
import { ApiAuthError, authErrorResponse, requireUser } from "@/lib/auth/server-auth";
import { getDb, HttpError, isAdminActor, serializeDoc } from "@/lib/adams-harness/server-store";
import { COLLECTIONS, type PlatformDocumentDoc, type TeamMemberDoc } from "@/lib/schema";

export const library = () => getDb().collection(COLLECTIONS.PLATFORM_DOCUMENTS);
export const details = z.object({
  name: z.string().trim().min(1).max(240),
  topicArea: z.string().trim().min(1).max(100),
  tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
});
export const memberIds = z.array(z.string().regex(/^[\w-]+$/)).max(500);

export async function viewer(req: NextRequest) {
  const actor = await requireUser(req);
  const id = actor.teamMemberId;
  const member = id ? (await getDb().collection(COLLECTIONS.TEAM_MEMBERS).doc(id).get()).data() : null;
  const admin = isAdminActor(actor);
  if (!admin && member?.status !== "active")
    throw new HttpError(403, "Active membership required");
  return {
    id,
    uid: actor.uid,
    name: [member?.firstName, member?.lastName].filter(Boolean).join(" ") || actor.email,
    admin,
    canReport: admin || member?.isSupervisor === true,
  };
}
export type Viewer = Awaited<ReturnType<typeof viewer>>;

export async function directory() {
  const snapshot = await getDb().collection(COLLECTIONS.TEAM_MEMBERS).get();
  return snapshot.docs
    .flatMap((d) => {
      const m = d.data() as TeamMemberDoc;
      return m.status !== "active"
        ? []
        : [
            {
              id: d.id,
              name: [m.firstName, m.lastName].filter(Boolean).join(" ") || m.emailPrimary || d.id,
              shares: m.receiptShareWith ?? [],
            },
          ];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function manages(v: Viewer, d: PlatformDocumentDoc) {
  return v.admin || (d.ownerTeamMemberId ? v.id === d.ownerTeamMemberId : v.uid === d.uploadedById);
}
export function visible(v: Viewer, d: PlatformDocumentDoc) {
  return (
    manages(v, d) ||
    (!!v.id && d.sharedWith?.includes(v.id)) ||
    ["organization", "public", "team"].includes(d.visibility)
  );
}
export function describe(v: Viewer, d: PlatformDocumentDoc, full = false) {
  const manage = manages(v, d);
  return serializeDoc({
    id: d.id,
    name: d.name,
    ownerName: d.ownerName ?? d.uploadedByName,
    ownerTeamMemberId: d.ownerTeamMemberId,
    topicArea: d.topicArea,
    tags: d.tags,
    folder: d.folder,
    fileType: d.fileType,
    fileSize: d.fileSize,
    createdAt: d.createdAt,
    subjectMemberIds: d.subjectMemberIds,
    manage,
    reportMarkdown: full ? d.reportMarkdown : undefined,
    sharedWith: manage ? (d.sharedWith ?? []) : undefined,
    shareToken: full && manage && d.shareEnabled ? d.shareToken : undefined,
  });
}
export function json(data: unknown) {
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
export function failure(e: unknown) {
  if (e instanceof ApiAuthError) return authErrorResponse(e);
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
  if (e instanceof z.ZodError || e instanceof SyntaxError)
    return Response.json({ error: "Invalid input. Check the fields and try again." }, { status: 400 });
  console.error("Document or report request failed", e instanceof Error ? e.name : "unknown");
  return Response.json({ error: "Unable to complete the request." }, { status: 500 });
}
