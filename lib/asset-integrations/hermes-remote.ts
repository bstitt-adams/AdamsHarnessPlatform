/**
 * Remote MDM inventory fetched through the Hermes agent's own Jamf Pro /
 * NinjaOne integrations — the agent holds the working credentials, so the
 * platform doesn't need direct OAuth config to search or link.
 *
 * `requestHermesStructured` drives a single agent turn that queries the MDM
 * and returns normalized JSON rows. Latency is seconds-to-a-minute; callers
 * should treat it as an interactive search, not a page-load feed.
 */
import { z } from "zod";
import { requestHermesStructured } from "@/lib/hermes/client";
import type { AssetProvider, AssetRemoteType } from "@/lib/schema";
import type { RemoteAsset } from "./types";

export interface HermesRemoteRow {
  remoteType: string;
  remoteId: string;
  displayName: string;
  serialNumber?: string;
  assetTag?: string;
  manufacturer?: string;
  model?: string;
  status?: string;
  ownerUid?: string;
  ownerName?: string;
  ownerEmail?: string;
  deviceType?: string;
  lastContact?: string;
}

const rowSchema = z.object({
  id: z.union([z.string(), z.number()]).nullish(),
  remoteId: z.union([z.string(), z.number()]).nullish(),
  name: z.string().nullish(),
  displayName: z.string().nullish(),
  serialNumber: z.string().nullish(),
  serial: z.string().nullish(),
  assetTag: z.string().nullish(),
  manufacturer: z.string().nullish(),
  model: z.string().nullish(),
  status: z.string().nullish(),
  ownerName: z.string().nullish(),
  ownerEmail: z.string().nullish(),
  ownerUid: z.string().nullish(),
  assignedUser: z.string().nullish(),
  username: z.string().nullish(),
  type: z.string().nullish(),
  deviceType: z.string().nullish(),
  lastContact: z.string().nullish(),
});

const responseSchema = z.object({
  devices: z.array(rowSchema),
  total: z.number().nullish(),
  error: z.string().nullish(),
});

const PROVIDER_HINTS: Record<AssetProvider, { label: string; kinds: string; typeDefault: string }> = {
  jamf: {
    label: "Jamf Pro",
    kinds: "mobile devices (iPhones/iPads) and computers",
    typeDefault: "jamfMobile",
  },
  ninjaOne: {
    label: "NinjaOne (NinjaRMM)",
    kinds: "managed devices (laptops/desktops/servers)",
    typeDefault: "ninjaManaged",
  },
};

async function fetchHermesRows(
  provider: AssetProvider,
  { query = "", excludeIds = [], maxResults = 50, timeoutMs = 120_000 }: { query?: string; excludeIds?: string[]; maxResults?: number; timeoutMs?: number },
): Promise<{ rows: HermesRemoteRow[]; total?: number; error?: string }> {
  const hint = PROVIDER_HINTS[provider];
  const qPart = query.trim()
    ? `matching "${query.trim()}" (match against device name, serial number, owner/user name, model, or asset tag)`
    : "";
  const excludePart = excludeIds.length
    ? ` Exclude records already returned (ids: ${excludeIds.slice(-400).join(", ")}).`
    : "";

  const { data } = await requestHermesStructured({
    systemPrompt:
      "You are a data bridge between the caller and your MDM integrations. " +
      "Use your integrations/tools to fetch REAL records only — never fabricate rows, ids, or serials. " +
      "Output strict JSON only.",
    messages: [
      {
        role: "user",
        content:
          `Using your ${hint.label} integration, fetch up to ${maxResults} ${hint.kinds} ${qPart}.${excludePart} ` +
          `Reply JSON: {"devices":[{"id":remote record id as string,"displayName":device name,"serialNumber","assetTag","manufacturer","model","status","ownerName":assigned person's name if any,"ownerEmail","ownerUid","type":device class,"lastContact"}],"total":approximate_total_count} ` +
          `or {"devices":[],"error":"reason"}. Omit a field or use null when the source lacks it.`,
      },
    ],
    schema: responseSchema,
    temperature: 0,
    timeoutMs,
  });

  if (data.error) return { rows: [], total: data.total ?? undefined, error: data.error };

  const rows: HermesRemoteRow[] = data.devices
    .map((d): HermesRemoteRow | null => {
      const remoteId = String(d.remoteId ?? d.id ?? "").trim();
      const displayName = (d.displayName ?? d.name ?? "").trim();
      if (!remoteId && !displayName) return null;
      return {
        remoteType: hint.typeDefault,
        remoteId: remoteId || displayName,
        displayName: displayName || remoteId,
        serialNumber: d.serialNumber ?? d.serial ?? undefined,
        assetTag: d.assetTag ?? undefined,
        manufacturer: d.manufacturer ?? undefined,
        model: d.model ?? undefined,
        status: d.status ?? undefined,
        ownerUid: d.ownerUid ?? undefined,
        ownerName: d.ownerName ?? d.assignedUser ?? undefined,
        ownerEmail: d.ownerEmail ?? undefined,
        deviceType: d.deviceType ?? d.type ?? undefined,
        lastContact: d.lastContact ?? undefined,
      };
    })
    .filter((r): r is HermesRemoteRow => r !== null);

  return { rows, total: data.total ?? undefined };
}

/**
 * Ask Hermes to search the provider's inventory. `query` may be empty (returns
 * a first page). Throws on transport/parse failure — callers should surface
 * `error` fields from Hermes as messages, not crashes.
 */
export async function searchRemoteViaHermes(
  provider: AssetProvider,
  query: string,
  maxResults = 50,
): Promise<{ rows: HermesRemoteRow[]; total?: number; error?: string }> {
  return fetchHermesRows(provider, { query, maxResults });
}

function hermesRemoteType(provider: AssetProvider, row: HermesRemoteRow): AssetRemoteType {
  if (provider === "jamf") {
    return /computer|mac|laptop|desktop/i.test(row.deviceType || "") ? "jamfComputer" : "jamfMobile";
  }
  if (/staged/i.test(row.deviceType || row.status || "")) return "ninjaStaged";
  if (/unmanaged/i.test(row.deviceType || row.status || "")) return "ninjaUnmanaged";
  return "ninjaManaged";
}

/**
 * Page through the provider's full inventory via Hermes agent turns (the agent
 * holds the working credentials). Each turn asks for the next batch excluding
 * ids already returned; stops when the batch comes back empty, `total` is
 * reached, or the turn cap is hit.
 */
export async function listRemoteAssetsViaHermes(
  provider: AssetProvider,
  { maxResults = 100, maxTurns = 8 }: { maxResults?: number; maxTurns?: number } = {},
): Promise<RemoteAsset[]> {
  const seen = new Set<string>();
  const remotes: RemoteAsset[] = [];
  let total: number | undefined;

  for (let turn = 0; turn < maxTurns; turn++) {
    let rows: HermesRemoteRow[] = [];
    let lastError: string | undefined;
    // Retry each turn once — the Hermes sidecar occasionally restarts mid-call.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const page = await fetchHermesRows(provider, {
          maxResults,
          excludeIds: remotes.map((r) => r.remoteId),
          timeoutMs: 180_000,
        });
        rows = page.rows;
        if (page.total) total = page.total;
        lastError = page.error;
      } catch (error) {
        lastError = error instanceof Error ? error.message : "Hermes request failed";
      }
      if (!lastError) break;
    }
    if (lastError) {
      if (!remotes.length) throw new Error(lastError);
      break;
    }
    let fresh = 0;
    for (const row of rows) {
      if (seen.has(row.remoteId)) continue;
      seen.add(row.remoteId);
      fresh++;
      remotes.push({
        provider,
        remoteType: hermesRemoteType(provider, row),
        remoteId: row.remoteId,
        displayName: row.displayName,
        serialNumber: row.serialNumber,
        assetTag: row.assetTag,
        manufacturer: row.manufacturer,
        model: row.model,
        status: row.status,
        ownerUid: row.ownerUid,
        ownerName: row.ownerName,
        ownerEmail: row.ownerEmail,
        lastContact: row.lastContact,
        raw: { ...row },
      });
    }
    if (!fresh || (total && remotes.length >= total)) break;
  }
  return remotes;
}
