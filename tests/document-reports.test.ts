import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { pgAdminDb } from "../lib/db/admin-shim";
import type { PlatformDocumentDoc } from "../lib/schema";

// Select the shim before importing any module that initializes adminDb.
process.env.DATA_BACKEND = "postgres";
const actor = { id: "supervisor", uid: "user", name: "Supervisor", admin: false, canReport: true };
const token = "a".repeat(64);
const doc = {
  visibility: "private",
  ownerTeamMemberId: "owner",
  sharedWith: [actor.id],
  shareEnabled: true,
  shareToken: token,
  name: "Report",
  reportMarkdown: "Summary",
} as PlatformDocumentDoc;

test("named recipient can read but cannot manage or see the bearer link", async () => {
  const { describe, manages, visible } = await import("../lib/documents/server");
  assert.ok(visible(actor, doc));
  assert.equal(manages(actor, doc), false);
  assert.equal(describe(actor, doc, true).shareToken, undefined);
  assert.ok(!visible({ ...actor, id: "other" }, doc));
  assert.ok(manages({ ...actor, admin: true }, doc));
});

test("public viewer projects only the report; revocation invalidates the same URL", async (t) => {
  const { GET: publicDocument } = await import("../app/api/public/documents/[token]/route");
  let enabled = true;
  t.mock.method(pgAdminDb, "collection", () => ({
    where: () => ({
      limit: () => ({ get: async () => ({ docs: [{ data: () => ({ ...doc, shareEnabled: enabled }) }] }) }),
    }),
  }));
  const load = () =>
    publicDocument(new NextRequest(`https://example.invalid/api/public/documents/${token}`), {
      params: Promise.resolve({ token }),
    });
  assert.deepEqual(await (await load()).json(), { name: "Report", reportMarkdown: "Summary" });
  enabled = false;
  assert.equal((await load()).status, 404);
});

test("monthly supervisor snapshot excludes unshared receipts, other months and other people's orders", async (t) => {
  const { reportRows } = await import("../lib/reports/context");
  const { renderReport } = await import("../lib/reports/generate");
  const receipt = {
    requesterTeamMemberId: "one",
    merchant: "Shop",
    purchaseDate: "2026-01-01",
    category: "Tools",
  };
  const rows: Record<string, object[]> = {
    teamMembers: [
      { status: "active", firstName: "One", receiptShareWith: [actor.id] },
      { status: "active", firstName: "Two" },
    ],
    userReceipts: [
      { ...receipt, amount: 0.1 },
      { ...receipt, amount: 0.2 },
      { ...receipt, amount: 500, requesterTeamMemberId: "two" },
      { ...receipt, amount: 100, purchaseDate: "2025-12-31" },
    ],
    userOrders: [
      {
        requesterTeamMemberId: "one",
        orderNumber: "private",
        createdAt: { toDate: () => new Date("2026-01-01") },
      },
    ],
  };
  t.mock.method(pgAdminDb, "collection", (name: string) => ({
    get: async () => ({ docs: rows[name].map((value, i) => ({ id: i ? "two" : "one", data: () => value })) }),
  }));
  const selected = await reportRows(actor, "", "2026-01");
  assert.equal(selected.length, 2);
  await assert.rejects(reportRows(actor, "two", ""), /scope/);
  const result = renderReport(selected, {
    title: "January",
    topicArea: "Expenses",
    source: "both",
    groupBy: "category",
    from: "",
    to: "",
    person: "",
    vendor: "",
    category: "",
    jobsite: "",
    status: "",
  });
  assert.match(result!.markdown, /\$0\.30 receipt spend/);
  assert.deepEqual(result!.subjectMemberIds, ["one"]);
});
