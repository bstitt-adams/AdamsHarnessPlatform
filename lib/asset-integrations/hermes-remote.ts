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
import type { AssetProvider } from "@/lib/schema";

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
  const hint = PROVIDER_HINTS[provider];
  const qPart = query.trim()
    ? `matching "${query.trim()}" (match against device name, serial number, owner/user name, model, or asset tag)`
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
          `Using your ${hint.label} integration, fetch up to ${maxResults} ${hint.kinds} ${qPart}. ` +
          `Reply JSON: {"devices":[{"id":remote record id as string,"displayName":device name,"serialNumber","assetTag","manufacturer","model","status","ownerName":assigned person's name if any,"ownerEmail","ownerUid","type":device class,"lastContact"}],"total":approximate_total_count} ` +
          `or {"devices":[],"error":"reason"}. Omit a field or use null when the source lacks it.`,
      },
    ],
    schema: responseSchema,
    temperature: 0,
    timeoutMs: 120_000,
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
