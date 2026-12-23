import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { z } from "zod";
import { assertValidMemberIds, HttpError } from "@/lib/adams-harness/server-store";
import {
  describe,
  details,
  failure,
  json,
  library,
  manages,
  memberIds,
  viewer,
  visible,
} from "@/lib/documents/server";
import { download, storedFile } from "@/lib/documents/upload";
import type { PlatformDocumentDoc } from "@/lib/schema";

type Ctx = { params: Promise<{ id: string }> };
async function resolve(req: NextRequest, ctx: Ctx, edit = false) {
  const v = await viewer(req);
  const { id } = await ctx.params;
  if (!/^[\w-]+$/.test(id)) throw new HttpError(404, "Document not found");
  const ref = library().doc(id);
  const snap = await ref.get();
  const doc = { ...snap.data(), id } as PlatformDocumentDoc;
  if (!snap.exists || !(edit ? manages(v, doc) : visible(v, doc)))
    throw new HttpError(404, "Document not found");
  return { ref, doc, v };
}
export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const { doc, v } = await resolve(req, ctx);
    return req.nextUrl.searchParams.has("download") ? await download(doc) : json(describe(v, doc, true));
  } catch (e) {
    return failure(e);
  }
}
export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const { ref, doc, v } = await resolve(req, ctx, true);
    const patch = details
      .partial()
      .extend({ sharedWith: memberIds.optional(), shareEnabled: z.boolean().optional() })
      .strict()
      .parse(await req.json());
    if (patch.sharedWith) await assertValidMemberIds(patch.sharedWith);
    const now = new Date();
    const change = {
      ...patch,
      updatedAt: now,
      lastModifiedById: v.uid,
      lastModifiedByName: v.name,
      ...(patch.shareEnabled === true && !doc.shareEnabled
        ? { shareToken: randomBytes(32).toString("hex"), shareTokenCreatedAt: now }
        : patch.shareEnabled === false
          ? { shareToken: "", shareRevokedAt: now }
          : {}),
    };
    await ref.update(change);
    return json(describe(v, { ...(await ref.get()).data(), id: ref.id } as PlatformDocumentDoc, true));
  } catch (e) {
    return failure(e);
  }
}
export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const { ref, doc } = await resolve(req, ctx, true);
    if (doc.storagePath) await storedFile(doc.storagePath).delete({ ignoreNotFound: true });
    await ref.delete();
    return json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
