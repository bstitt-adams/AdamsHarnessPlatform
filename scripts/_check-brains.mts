import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { adminDb } = await import("../lib/firebase-admin");
const brains = await adminDb!.collection("adamsBrains").get();
console.log("brains:", brains.size);
for (const d of brains.docs) { const v = d.data(); console.log("-", d.id, v.name, "| dept:", v.departmentId, "| status:", v.status, "| audience:", v.audience); }
const depts = await adminDb!.collection("departments").limit(10).get();
console.log("departments:", depts.size);
for (const d of depts.docs) { const v = d.data(); console.log("-", d.id, v.name); }
const sources = await adminDb!.collection("brainSources").limit(10).get();
console.log("brainSources:", sources.size);
process.exit(0);
