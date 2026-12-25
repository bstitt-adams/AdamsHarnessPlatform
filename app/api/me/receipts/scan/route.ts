import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { ApiAuthError, authErrorResponse, requireUser } from "@/lib/auth/server-auth";
import { createOpenAIClient } from "@/lib/openai-config";
import {
  MAX_RECEIPT_PHOTOS,
  PAYMENT_METHODS,
  RECEIPT_CATEGORIES,
  normalizeScan,
} from "@/lib/receipts/receipt-rules";

const input = z.strictObject({
  images: z
    .array(z.string().regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/).max(600_000))
    .min(1)
    .max(MAX_RECEIPT_PHOTOS),
});

const PROMPT = `Read this purchase receipt (the images are pages of one receipt) and return JSON with:
- merchant: the store or vendor name as printed
- amount: the final total paid, as a number, including tax
- purchaseDate: the purchase date as YYYY-MM-DD
- category: one of ${RECEIPT_CATEGORIES.join(", ")}
- paymentMethod: one of ${PAYMENT_METHODS.join(", ")}; use "Other" for a card you cannot classify
- orderNumber: an order, invoice or PO number if one is printed
Use null for anything you cannot read with confidence. Do not guess.`;

/**
 * POST /api/me/receipts/scan — reads a photographed receipt and suggests the
 * form fields. Nothing is stored; the employee reviews before saving.
 */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireUser(request);
    if (isRateLimited(`receipt-scan:${actor.uid}`, 20, 60_000)) {
      return NextResponse.json({ error: "Too many scans. Try again in a minute." }, { status: 429 });
    }
    const parsed = input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid receipt photo" }, { status: 400 });

    const openai = await createOpenAIClient();
    if (!openai) return NextResponse.json({ error: "Receipt reading is not configured" }, { status: 503 });

    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0,
      max_tokens: 300,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: PROMPT },
            ...parsed.data.images.map((url) => ({ type: "image_url" as const, image_url: { url, detail: "high" as const } })),
          ],
        },
      ],
    });
    let raw: unknown = null;
    try {
      raw = JSON.parse(completion.choices[0]?.message?.content || "null");
    } catch {
      // Unreadable reply: fall through to an empty suggestion.
    }
    return NextResponse.json({ fields: normalizeScan(raw, new Date().toISOString().slice(0, 10)) });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    console.error("Receipt scan error:", { errorType: error instanceof Error ? error.name : "unknown" });
    return NextResponse.json({ error: "Could not read the receipt" }, { status: 502 });
  }
}
