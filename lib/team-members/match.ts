/**
 * Shared team-member matcher — used by the Entra directory sync (find the
 * member a Graph user maps to) and the newHires link pass (find the member a
 * workbook row maps to).
 *
 * Match chain, strongest first:
 *   entraOid → eeCode → email (primary or secondary, case-insensitive) →
 *   exact "first last" name pair
 */
export interface MemberLite {
  id: string;
  firstName?: string;
  lastName?: string;
  eeCode?: string;
  emailPrimary?: string;
  emailSecondary?: string;
  entraOid?: string;
  status?: string;
  [k: string]: unknown;
}

export interface MemberMatchMaps {
  byOid: Map<string, MemberLite>;
  byEe: Map<string, MemberLite>;
  byEmail: Map<string, MemberLite>;
  byName: Map<string, MemberLite>;
}

export type MemberMatchBy = "entraOid" | "eeCode" | "email" | "name";

export function buildMemberMaps(members: MemberLite[]): MemberMatchMaps {
  const byOid = new Map<string, MemberLite>();
  const byEe = new Map<string, MemberLite>();
  const byEmail = new Map<string, MemberLite>();
  const byName = new Map<string, MemberLite>();
  for (const m of members) {
    if (m.entraOid) byOid.set(m.entraOid, m);
    if (m.eeCode) byEe.set(m.eeCode, m);
    for (const e of [m.emailPrimary, m.emailSecondary]) {
      if (e) byEmail.set(String(e).toLowerCase(), m);
    }
    const name = `${(m.firstName ?? "").trim()} ${(m.lastName ?? "").trim()}`.toLowerCase();
    if (name.trim()) byName.set(name, m);
  }
  return { byOid, byEe, byEmail, byName };
}

export interface MatchProbe {
  entraOid?: string;
  eeCode?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
}

export function matchMember(
  maps: MemberMatchMaps,
  probe: MatchProbe,
): { member: MemberLite; matchedBy: MemberMatchBy } | null {
  if (probe.entraOid) {
    const m = maps.byOid.get(probe.entraOid);
    if (m) return { member: m, matchedBy: "entraOid" };
  }
  if (probe.eeCode) {
    const m = maps.byEe.get(probe.eeCode);
    if (m) return { member: m, matchedBy: "eeCode" };
  }
  if (probe.email) {
    const m = maps.byEmail.get(probe.email.toLowerCase());
    if (m) return { member: m, matchedBy: "email" };
  }
  const name = `${(probe.firstName ?? "").trim()} ${(probe.lastName ?? "").trim()}`.toLowerCase();
  if (name.trim()) {
    const m = maps.byName.get(name);
    if (m) return { member: m, matchedBy: "name" };
  }
  return null;
}

/** register a member into the maps after it is created/updated so later rows
 * in the same run can match it. */
export function indexMember(maps: MemberMatchMaps, m: MemberLite): void {
  if (m.entraOid) maps.byOid.set(m.entraOid, m);
  if (m.eeCode) maps.byEe.set(m.eeCode, m);
  for (const e of [m.emailPrimary, m.emailSecondary]) {
    if (e) maps.byEmail.set(String(e).toLowerCase(), m);
  }
  const name = `${(m.firstName ?? "").trim()} ${(m.lastName ?? "").trim()}`.toLowerCase();
  if (name.trim()) maps.byName.set(name, m);
}
