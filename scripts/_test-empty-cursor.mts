import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { resolveAssetIntegrationConfig } = await import("../lib/asset-integrations/config");
const { getProviderClient } = await import("../lib/asset-integrations/providers");
const config = await resolveAssetIntegrationConfig();
const client = getProviderClient("jamf", config);
// This is exactly what listRemoteAssets' direct() does: cursor starts "".
const page = await client.listDevices("");
console.log("empty-cursor assets:", page.assets.length, "nextCursor:", page.nextCursor);
console.log(page.assets.slice(0, 2).map((a) => `${a.remoteType}|${a.remoteId}|${a.displayName}`));
process.exit(0);
