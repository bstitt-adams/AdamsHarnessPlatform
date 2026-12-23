import { NextRequest } from "next/server";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { HttpError } from "@/lib/adams-harness/server-store";
import { failure, json, library } from "@/lib/documents/server";
import { download } from "@/lib/documents/upload";
import type { PlatformDocumentDoc } from "@/lib/schema";

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0] || "unknown";
    if (isRateLimited(`document:${ip}`, 60, 60000)) throw new HttpError(429, "Please try again later");
    const { token } = await params;
    const missing = new HttpError(404, "Link unavailable");
    if (!/^[a-f0-9]{64}$/.test(token)) throw missing;
    const snap = await library().where("shareToken", "==", token).limit(1).get();
    const doc = snap.docs[0]?.data() as PlatformDocumentDoc | undefined;
    if (!doc?.shareEnabled || doc.shareToken !== token) throw missing;
    return req.nextUrl.searchParams.has("download")
      ? await download(doc)
      : json({ name: doc.name, reportMarkdown: doc.reportMarkdown, fileSize: doc.fileSize });
  } catch (e) {
    return failure(e);
  }
}
