import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { resolveAssetIntegrationConfig } = await import("../lib/asset-integrations/config");
const { listRemoteAssets } = await import("../lib/asset-integrations/sync");
const { matchRemoteOwner } = await import("../lib/asset-integrations/member-match");
const { adminDb } = await import("../lib/firebase-admin");
const config = await resolveAssetIntegrationConfig();
const remotes = await listRemoteAssets("jamf", config, 50);
const members: any[] = (await adminDb!.collection("teamMembers").get()).docs.map(d => ({ id: d.id, ...d.data() }));
let emailHit = 0, fuzzyHit = 0, none = 0, withName = 0;
const examples: string[] = [];
for (const r of remotes) {
  if (r.ownerEmail) { emailHit++; continue; }
  if (r.ownerName) withName++;
  const { candidates } = matchRemoteOwner(r, members as any, 2);
  const top = candidates[0];
  if (top && top.confidence === "strong" && top.score - (candidates[1]?.score ?? 0) >= 0.15) {
    fuzzyHit++;
    if (examples.length < 12) examples.push(`${r.displayName} -> ${(members.find((m:any)=>m.id===top.memberId) as any)?.emailPrimary ?? top.memberId}`);
  } else none++;
}
console.log({ total: remotes.length, emailHit, withName, fuzzyHit, none });
console.log(examples.join("\n"));
process.exit(0);
