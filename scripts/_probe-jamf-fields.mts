import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { resolveAssetIntegrationConfig } = await import("../lib/asset-integrations/config");
const config = await resolveAssetIntegrationConfig();
const { baseUrl, clientId, clientSecret } = config.jamf;
const tok = await fetch(`${baseUrl}/api/oauth/token`, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret }),
});
const { access_token } = await tok.json();
const r = await fetch(`${baseUrl}/api/v2/mobile-devices/detail?section=GENERAL&section=USER_AND_LOCATION&page=0&page-size=3`, { headers: { Authorization: `Bearer ${access_token}` } });
const data = await r.json();
for (const d of data.results || []) {
  console.log(JSON.stringify({ name: d.name, userAndLocation: d.userAndLocation, general: d.general && { name: d.general.name, displayName: d.general.displayName } }, null, 1).slice(0, 800));
}
process.exit(0);
