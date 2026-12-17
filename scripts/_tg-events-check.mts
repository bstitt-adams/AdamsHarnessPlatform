import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { adminDb } = await import("../lib/firebase-admin");
for (const col of ["telegramPlatformEvents", "telegramPlatformUpdates"]) {
  const snap = await adminDb!.collection(col).orderBy("createdAt", "desc").limit(3).get().catch(async () => {
    return adminDb!.collection(col).limit(3).get();
  });
  console.log(`=== ${col} (${snap.docs.length}) ===`);
  for (const d of snap.docs) {
    const data = d.data() as Record<string, unknown>;
    const ts = (data.createdAt as { toDate?: () => Date })?.toDate?.() || data.createdAt;
    console.log(d.id, "|", ts, "|", JSON.stringify({ ...data, createdAt: undefined }).slice(0, 220));
  }
}
process.exit(0);
