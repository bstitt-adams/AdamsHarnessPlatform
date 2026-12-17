import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { adminDb } = await import("../lib/firebase-admin");
const snap = await adminDb!.collection("teamMembers")
  .select("firstName","lastName","mobile","workPhone","emailPrimary","status").limit(500).get();
for (const d of snap.docs) {
  const r = d.data() as Record<string,unknown>;
  const name = `${r.firstName||""} ${r.lastName||""}`.trim();
  if (/stitt|allen/i.test(name)) console.log(d.id, "|", name, "|", r.mobile||r.workPhone||"(no phone)", "|", r.status);
}
console.log("scanned:", snap.docs.length);
process.exit(0);
