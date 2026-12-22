import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { adminDb } = await import("../lib/firebase-admin");
const snap = await adminDb!.collection("userAssets").limit(8).get();
for (const d of snap.docs) {
  const v = d.data();
  const keys = Object.keys(v).filter(k => /owner|assign|user|email|member/i.test(k));
  console.log(d.id, "|", v.assetName || v.displayName, "|", keys.map(k => `${k}=${JSON.stringify(v[k])}`).join(" "));
}
process.exit(0);
