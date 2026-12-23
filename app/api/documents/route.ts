import { NextRequest } from "next/server";
import { z } from "zod";
import { HttpError } from "@/lib/adams-harness/server-store";
import {
  describe,
  details,
  directory,
  failure,
  json,
  library,
  memberIds,
  viewer,
  visible,
} from "@/lib/documents/server";
import { storedFile, upload } from "@/lib/documents/upload";
import type { PlatformDocumentDoc } from "@/lib/schema";

export async function GET(req: NextRequest) {
  try {
    const v = await viewer(req);
    const [snapshot, people] = await Promise.all([library().get(), directory()]);
    const p = req.nextUrl.searchParams;
    const owner = p.get("owner"),
      topic = p.get("topic"),
      folder = p.get("folder"),
      q = p.get("q")?.toLowerCase();
    const from = Date.parse(p.get("from") || ""),
      to = Date.parse(p.get("to") || "");
    const documents = snapshot.docs
      .map((s) => ({ ...s.data(), id: s.id }) as PlatformDocumentDoc)
      .filter((d) => visible(v, d))
      .filter((d) => {
        const time = d.createdAt.toDate().getTime();
        return (
          !(time < from || time > to) &&
          (!owner || owner === d.ownerTeamMemberId || d.subjectMemberIds?.includes(owner)) &&
          (!topic || d.topicArea === topic) &&
          (!folder || d.folder === folder) &&
          (!q ||
            [d.name, d.ownerName, d.topicArea, d.reportMarkdown, ...(d.tags ?? [])]
              .join(" ")
              .toLowerCase()
              .includes(q))
        );
      })
      .sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis())
      .map((d) => describe(v, d));
    return json({
      documents,
      people: people.map(({ id, name }) => ({ id, name })),
      canReport: v.canReport,
      memberId: v.id,
    });
  } catch (e) {
    return failure(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const v = await viewer(req);
    const ref = library().doc();
    const form = req.headers.get("content-type")?.startsWith("multipart/form-data")
      ? await req.formData()
      : null;
    const input = form ? JSON.parse(String(form.get("metadata"))) : await req.json();
    const meta = details.parse(input);
    const file = form?.get("file");
    if (!form && !v.canReport) throw new HttpError(403, "Supervisor or administrator required");
    if (form && !(file instanceof File)) throw new HttpError(400, "Choose a file");
    const report = form
      ? null
      : z
          .object({
            reportMarkdown: z.string().trim().min(1).max(150000),
            subjectMemberIds: memberIds.default([]),
          })
          .parse(input);
    const attachment = file instanceof File ? await upload(file, v.id ?? v.uid, ref.id) : null;
    const now = new Date();
    const data = {
      ...meta,
      ownerTeamMemberId: v.id ?? "",
      ownerName: v.name,
      uploadedById: v.uid,
      uploadedByName: v.name,
      createdAt: now,
      updatedAt: now,
      version: 1,
      isLatestVersion: true,
      visibility: "private",
      shareEnabled: false,
      sharedWith: [],
      metadata: {},
      ...(attachment
        ? { ...attachment, folder: "internal", source: "upload" }
        : {
            ...report,
            folder: "reports",
            source: "ai-generated",
            fileType: "other",
            mimeType: "text/markdown",
            storagePath: "",
            fileSize: Buffer.byteLength(report!.reportMarkdown),
          }),
    };
    try {
      await ref.set(data);
    } catch (e) {
      if (attachment) await storedFile(attachment.storagePath).delete({ ignoreNotFound: true });
      throw e;
    }
    return json({ id: ref.id });
  } catch (e) {
    return failure(e);
  }
}
