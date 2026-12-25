import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_RECEIPT_PHOTOS,
  MAX_TOTAL_ATTACHMENT_BYTES,
  PHOTO_TARGET_BYTES,
  dataUrlBytes,
  findLikelyDuplicate,
  isPlatformReceiptEmail,
  normalizeScan,
  receiptMarker,
} from "./receipt-rules";

const SENDER = "info@adams-electric.com";

test("three compressed photos fit inside the per-receipt limit", () => {
  assert.ok(PHOTO_TARGET_BYTES * MAX_RECEIPT_PHOTOS <= MAX_TOTAL_ATTACHMENT_BYTES);
  assert.equal(dataUrlBytes("data:image/jpeg;base64," + "A".repeat(4000)), 3000);
});

test("the scanner skips platform copies, including forwards, but not real receipts", () => {
  const marker = receiptMarker("abc_123-XYZ");
  assert.equal(marker, "[AE-RCPT:abc_123-XYZ]");
  assert.ok(isPlatformReceiptEmail({ subject: `Receipt copy: Home Depot $42.10 ${marker}`, from: SENDER }, SENDER));
  assert.ok(isPlatformReceiptEmail({ subject: `FW: Receipt copy: Home Depot ${marker}`, from: "someone@else.com" }, SENDER));
  assert.ok(isPlatformReceiptEmail({ subject: "Fwd", preview: `see below ${marker}`, from: "a@b.com" }, SENDER));
  // Marker stripped by a mail client: the sender plus subject prefix still identifies it.
  assert.ok(isPlatformReceiptEmail({ subject: "Receipt copy: Shell $30.00", from: "INFO@adams-electric.com" }, SENDER));
  assert.ok(!isPlatformReceiptEmail({ subject: "Your Home Depot receipt", from: "orders@homedepot.com" }, SENDER));
  assert.ok(!isPlatformReceiptEmail({ subject: "Your order receipt", from: SENDER }, SENDER));
  assert.ok(!isPlatformReceiptEmail({ subject: null, from: null }, SENDER));
});

test("receiptMarker cannot be broken out of by a hostile id", () => {
  assert.equal(receiptMarker("a]b [AE-RCPT:x"), "[AE-RCPT:abAE-RCPTx]");
});

test("findLikelyDuplicate needs the same total on the same day", () => {
  const existing = [
    { id: "1", merchant: "The Home Depot", amount: 42.1, purchaseDate: "2026-12-20", importedFrom: "email" },
    { id: "2", merchant: "Shell", amount: 42.1, purchaseDate: "2026-12-21" },
  ];
  const hit = findLikelyDuplicate(existing, { merchant: "HOME DEPOT #4411", amount: 42.1, purchaseDate: "2026-12-20" });
  assert.equal(hit?.receipt.id, "1");
  assert.equal(hit?.confident, true);
  // Same total and day, different name: still flagged, but not confidently.
  const soft = findLikelyDuplicate(existing, { merchant: "Lowes", amount: 42.1, purchaseDate: "2026-12-21" });
  assert.equal(soft?.receipt.id, "2");
  assert.equal(soft?.confident, false);
  assert.equal(findLikelyDuplicate(existing, { merchant: "Home Depot", amount: 42.11, purchaseDate: "2026-12-20" }), null);
  assert.equal(findLikelyDuplicate(existing, { merchant: "Home Depot", amount: 42.1, purchaseDate: "2026-12-22" }), null);
  assert.equal(findLikelyDuplicate(existing, { merchant: "Home Depot", amount: 0, purchaseDate: "2026-12-20" }), null);
});

test("normalizeScan keeps usable fields and drops guesses", () => {
  const today = "2026-12-24";
  assert.deepEqual(
    normalizeScan(
      { merchant: " Graybar ", amount: "$1,204.50", purchaseDate: "2026-12-23", category: "materials", paymentMethod: "company card", orderNumber: "PO-88" },
      today,
    ),
    { merchant: "Graybar", amount: 1204.5, purchaseDate: "2026-12-23", category: "Materials", paymentMethod: "Company Card", orderNumber: "PO-88" },
  );
  // Future date, unknown category, non-positive and non-numeric totals are dropped.
  assert.deepEqual(normalizeScan({ merchant: "X", amount: -5, purchaseDate: "2027-01-01", category: "Snacks" }, today), { merchant: "X" });
  assert.deepEqual(normalizeScan({ amount: "twelve", purchaseDate: "12/23/2026" }, today), {});
  assert.deepEqual(normalizeScan({ purchaseDate: "2026-02-31" }, today).purchaseDate, undefined);
  assert.deepEqual(normalizeScan("not json", today), {});
  assert.deepEqual(normalizeScan({ merchant: null, amount: null }, today), {});
});
