import { getDb, HttpError } from "@/lib/adams-harness/server-store";
import { directory, type Viewer } from "@/lib/documents/server";
import { COLLECTIONS, type UserOrderDoc, type UserReceiptDoc } from "@/lib/schema";

export type Row = {
  person: string;
  memberId: string;
  date: string;
  vendor: string;
  jobsite: string;
  category: string;
  cents?: number;
  order?: string;
  status?: string;
};

export async function reportPeople(v: Viewer) {
  return (await directory())
    .filter((m) => v.admin || m.id === v.id || (!!v.id && m.shares.includes(v.id)))
    .map(({ id, name }) => ({ id, name }));
}

export async function reportRows(v: Viewer, person: string, month: string) {
  const people = new Map((await reportPeople(v)).map((m) => [m.id, m.name]));
  if (person && !people.has(person)) throw new HttpError(403, "This person is not in your report scope.");
  const [receipts, orders] = await Promise.all(
    [COLLECTIONS.USER_RECEIPTS, COLLECTIONS.USER_ORDERS].map((c) => getDb().collection(c).get()),
  );
  const rows: Row[] = [];
  for (const doc of receipts.docs) {
    const r = doc.data() as UserReceiptDoc;
    const id = r.requesterTeamMemberId;
    if (!people.has(id) || (person && person !== id) || (month && !r.purchaseDate?.startsWith(month)))
      continue;
    rows.push({
      memberId: id,
      person: people.get(id)!,
      date: r.purchaseDate || "",
      vendor: r.merchant || "",
      jobsite: r.jobsite || "",
      category: r.category || "Uncategorized",
      cents: Math.round(r.amount * 100),
    });
  }
  // Receipt sharing does not grant access to the member's orders.
  for (const doc of orders.docs) {
    const o = doc.data() as UserOrderDoc;
    const id = o.requesterTeamMemberId;
    if (!people.has(id) || (person && person !== id) || (!v.admin && id !== v.id)) continue;
    const date = o.createdAt?.toDate?.().toISOString().slice(0, 10) || "";
    if (month && !date.startsWith(month)) continue;
    rows.push({
      memberId: id,
      person: people.get(id)!,
      date,
      vendor: o.vendor || "",
      jobsite: o.jobsite || "",
      category: "Orders",
      order: `${o.orderNumber}: ${o.quantity} x ${o.itemSummary}`,
      status: o.status,
    });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}
