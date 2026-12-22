import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { resolveAssetIntegrationConfig } = await import("../lib/asset-integrations/config");
const config = await resolveAssetIntegrationConfig();
const { baseUrl, clientId, clientSecret } = config.ninjaOne;
const tok = await fetch(`${baseUrl}/ws/oauth/token`, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret, scope: "monitoring" }),
});
const tokBody = await tok.json();
console.log("token:", tok.status, Object.keys(tokBody));
const headers = { Authorization: `Bearer ${tokBody.access_token}`, Accept: "application/json" };
for (const path of ["/devices-detailed?pageSize=2", "/devices?pageSize=2", "/device-detailed?pageSize=2", "/organizations"]) {
  const r = await fetch(`${baseUrl}/ws/v2${path}`, { headers });
  const t = await r.text();
  console.log(path, "->", r.status, t.slice(0, 160));
}
process.exit(0);
