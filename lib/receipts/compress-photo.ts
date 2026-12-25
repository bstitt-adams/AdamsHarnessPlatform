import { PHOTO_TARGET_BYTES, dataUrlBytes } from "./receipt-rules";

/**
 * Shrinks a phone photo to a JPEG data URL that fits the inline-storage budget.
 * Phone cameras produce 3-8 MB files; a receipt stays legible at a fraction of
 * that. Browser-only (canvas).
 */
export async function compressPhoto(file: Blob, maxBytes = PHOTO_TARGET_BYTES): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    // Step down the long edge first, then quality, until the result fits.
    for (const edge of [1600, 1280, 1024, 800]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available");
      // JPEG has no alpha; without this a transparent PNG turns black.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.8, 0.65, 0.5]) {
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrlBytes(dataUrl) <= maxBytes) return dataUrl;
      }
    }
    throw new Error("Photo is too detailed to store; retake it closer to the receipt");
  } finally {
    bitmap.close();
  }
}
