import { z } from "zod";

export const RECEIPT_CATEGORIES = [
  "Materials",
  "Tools",
  "Fuel",
  "Meals",
  "Travel/Lodging",
  "Safety Equipment",
  "Office Supplies",
  "Training",
  "Other",
] as const;

export const PAYMENT_METHODS = ["Company Card", "Personal Card", "Cash", "Check", "Other"] as const;

/** Inline storage limits shared by the form, the scanner and the email route. */
export const MAX_ATTACHMENT_BYTES = 650 * 1024;
export const MAX_TOTAL_ATTACHMENT_BYTES = 800 * 1024;
export const MAX_RECEIPT_PHOTOS = 3;
/** Per-photo budget so three compressed pages fit under the total. */
export const PHOTO_TARGET_BYTES = Math.floor(MAX_TOTAL_ATTACHMENT_BYTES / MAX_RECEIPT_PHOTOS) - 8 * 1024;

export function dataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return Math.round((base64.length * 3) / 4);
}

// ----- keeping the email scanner from re-importing platform copies ------------

/**
 * Every copy the platform emails carries this marker in its subject. The
 * mailbox scanner skips anything that has it, including replies and forwards,
 * so a receipt logged in the platform is never imported a second time.
 */
const MARKER = /\[AE-RCPT:[A-Za-z0-9_-]{1,64}\]/;

export function receiptMarker(receiptId: string): string {
  return `[AE-RCPT:${receiptId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64)}]`;
}

export function isPlatformReceiptEmail(
  message: { subject?: string | null; preview?: string | null; from?: string | null },
  platformSender: string,
): boolean {
  if (MARKER.test(message.subject || "") || MARKER.test(message.preview || "")) return true;
  const from = (message.from || "").trim().toLowerCase();
  // The platform mailbox also sends other mail; only its receipt copies are skipped.
  return from !== "" && from === platformSender.trim().toLowerCase() && /^receipt copy\b/i.test(message.subject || "");
}

// ----- catching the same purchase logged twice --------------------------------

export type ReceiptKey = { id?: string; merchant: string; amount: number; purchaseDate: string; importedFrom?: string };

const words = (merchant: string) =>
  merchant.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2);

/**
 * A receipt already on file with the same total on the same day. A matching
 * merchant word makes it near-certain; without one it is still worth a warning,
 * because an emailed order confirmation often names the sender differently.
 */
export function findLikelyDuplicate<T extends ReceiptKey>(
  existing: T[],
  candidate: { merchant: string; amount: number; purchaseDate: string },
): { receipt: T; confident: boolean } | null {
  if (!(candidate.amount > 0) || !candidate.purchaseDate) return null;
  const same = existing.filter(
    (r) => Math.abs(r.amount - candidate.amount) < 0.005 && r.purchaseDate === candidate.purchaseDate,
  );
  if (!same.length) return null;
  const wanted = new Set(words(candidate.merchant));
  const named = same.find((r) => words(r.merchant).some((w) => wanted.has(w)));
  return { receipt: named ?? same[0], confident: Boolean(named) };
}

// ----- reading a photographed receipt -----------------------------------------

export const scanResultSchema = z.object({
  merchant: z.string().nullish(),
  amount: z.union([z.number(), z.string()]).nullish(),
  purchaseDate: z.string().nullish(),
  category: z.string().nullish(),
  paymentMethod: z.string().nullish(),
  orderNumber: z.string().nullish(),
});

export type ScannedReceipt = {
  merchant?: string;
  amount?: number;
  purchaseDate?: string;
  category?: (typeof RECEIPT_CATEGORIES)[number];
  paymentMethod?: (typeof PAYMENT_METHODS)[number];
  orderNumber?: string;
};

/** Date.parse accepts 2026-02-31 and rolls it into March; a round trip does not. */
function isRealDate(date: string): boolean {
  const parsed = new Date(date + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

/**
 * Keeps only fields that are usable as-is. A model reading a crumpled receipt
 * guesses; a blank field the employee fills in beats a wrong one they miss.
 */
export function normalizeScan(raw: unknown, today: string): ScannedReceipt {
  const parsed = scanResultSchema.safeParse(raw);
  if (!parsed.success) return {};
  const v = parsed.data;
  const out: ScannedReceipt = {};
  const merchant = v.merchant?.trim();
  if (merchant) out.merchant = merchant.slice(0, 120);
  const amount = typeof v.amount === "string" ? Number(v.amount.replace(/[$,\s]/g, "")) : v.amount;
  if (typeof amount === "number" && Number.isFinite(amount) && amount > 0 && amount < 1_000_000) {
    out.amount = Math.round(amount * 100) / 100;
  }
  const date = v.purchaseDate?.trim();
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && isRealDate(date) && date <= today && date >= "2015-01-01") {
    out.purchaseDate = date;
  }
  const category = RECEIPT_CATEGORIES.find((c) => c.toLowerCase() === v.category?.trim().toLowerCase());
  if (category) out.category = category;
  const payment = PAYMENT_METHODS.find((p) => p.toLowerCase() === v.paymentMethod?.trim().toLowerCase());
  if (payment) out.paymentMethod = payment;
  const order = v.orderNumber?.trim();
  if (order && order.length <= 60) out.orderNumber = order;
  return out;
}
