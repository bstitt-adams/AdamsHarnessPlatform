import { adminStorage } from "@/lib/firebase-admin";
import { HttpError } from "@/lib/adams-harness/server-store";
import type { PlatformDocumentDoc } from "@/lib/schema";

const formats: Record<string, PlatformDocumentDoc["fileType"]> = {
  "application/pdf": "pdf",
  "image/jpeg": "image",
  "image/png": "image",
  "text/plain": "other",
  "text/csv": "other",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
};

export function storedFile(path: string) {
  if (!adminStorage) throw new HttpError(503, "Document storage is not configured.");
  if (!/^documents\/[\w-]+\/[\w-]+\/[\w.-]+$/.test(path)) throw new HttpError(404, "File unavailable");
  return adminStorage.bucket().file(path);
}

export async function upload(file: File, member: string, id: string) {
  if (!file.size || file.size > 15 * 1024 * 1024 || !Object.hasOwn(formats, file.type)) {
    throw new HttpError(400, "Choose a PDF, PNG, JPEG, text, CSV or Office document up to 15 MB.");
  }
  const filename = file.name.replace(/[^\w.-]/g, "_").slice(-180);
  const storagePath = `documents/${member}/${id}/${filename}`;
  await storedFile(storagePath).save(Buffer.from(await file.arrayBuffer()), {
    resumable: false,
    contentType: file.type,
    metadata: { cacheControl: "private, no-store" },
  });
  return { storagePath, fileType: formats[file.type], mimeType: file.type, fileSize: file.size };
}

export async function download(doc: PlatformDocumentDoc) {
  const [bytes] = await storedFile(doc.storagePath).download();
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Disposition": `attachment; filename="${doc.storagePath.split("/").pop()}"`,
      "Content-Type": "application/octet-stream",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
