/**
 * Pull the full Entra directory via Graph app-only auth.
 * Requires User.Read.All admin consent on AdamsPlatform-ReceiptImport
 * (same GRAPH_* envs as the receipt import). A 403/401 response almost
 * always means that consent hasn't been granted yet.
 */
import { graphAppToken } from "@/lib/graph/app-token";

export interface EntraUser {
  id: string;
  accountEnabled: boolean;
  userType: string; // "Member" | "Guest"
  givenName: string | null;
  surname: string | null;
  displayName: string | null;
  mail: string | null;
  userPrincipalName: string;
  mobilePhone: string | null;
  businessPhones: string[];
  jobTitle: string | null;
  officeLocation: string | null;
  employeeId: string | null;
  department: string | null;
}

const SELECT =
  "id,accountEnabled,userType,givenName,surname,displayName,mail,userPrincipalName,mobilePhone,businessPhones,jobTitle,officeLocation,employeeId,department";

export async function fetchEntraUsers(): Promise<EntraUser[]> {
  const token = await graphAppToken();
  const headers = { Authorization: `Bearer ${token}` };
  const users: EntraUser[] = [];
  let url: string | null = `https://graph.microsoft.com/v1.0/users?$top=999&$select=${SELECT}`;
  while (url) {
    const res = await fetch(url, { headers });
    const j = (await res.json()) as {
      value?: EntraUser[];
      "@odata.nextLink"?: string;
      error?: { code?: string; message?: string };
    };
    if (!res.ok) {
      const detail = j.error?.message ?? res.status;
      throw new Error(
        `Graph /users failed (${res.status}): ${detail} — likely missing User.Read.All admin consent on the app registration`,
      );
    }
    users.push(...(j.value ?? []));
    url = j["@odata.nextLink"] ?? null;
  }
  return users;
}

/** Best display name when givenName/surname are missing (guests, stubs). */
export function entraNames(u: EntraUser): { firstName: string; lastName: string } {
  const first = (u.givenName ?? "").trim();
  const last = (u.surname ?? "").trim();
  if (first || last) return { firstName: first, lastName: last };
  const display = (u.displayName ?? "").trim();
  if (display) {
    const parts = display.split(/\s+/);
    return { firstName: parts[0] ?? display, lastName: parts.slice(1).join(" ") };
  }
  const local = u.userPrincipalName.split("@")[0].replace(/[._-]+/g, " ").trim();
  const parts = local.split(/\s+/);
  return { firstName: parts[0] ?? local, lastName: parts.slice(1).join(" ") };
}
