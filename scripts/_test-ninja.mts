import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { resolveAssetIntegrationConfig } = await import("../lib/asset-integrations/config");
const { getProviderClient } = await import("../lib/asset-integrations/providers");
const config = await resolveAssetIntegrationConfig();
console.log("ninja base:", config.ninjaOne.baseUrl, "clientId:", config.ninjaOne.clientId.slice(0,10));
const client = getProviderClient("ninjaOne", config);
try {
  const page = await client.listDevices("");
  console.log("devices:", page.assets.length, "next:", page.nextCursor);
} catch (e) {
  console.log("THREW:", e instanceof Error ? e.message : e);
}
process.exit(0);
