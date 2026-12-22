/**
 * Remote-owner → teamMember matching for Jamf / NinjaOne remote assets.
 *
 * Exact: ownerEmail → emailPrimary/emailSecondary.
 * Fuzzy: token + bigram similarity on names, handling "Last, First" order,
 * middle names/initials, common nicknames, and firstInitial+lastName email
 * local-part conventions.
 * AI: requestHermesStructured reranks the top heuristic candidates with a
 * confidence + reason; falls back to heuristic ordering when Hermes is
 * unconfigured or fails — the feature never depends on it.
 */
import { z } from "zod";
import type { TeamMemberDoc } from "@/lib/schema";
import type { RemoteAsset } from "./types";

const NICKNAMES: Record<string, string> = {
  bob: "robert", bobby: "robert", rob: "robert",
  bill: "william", billy: "william", will: "william", liam: "william",
  mike: "michael", mick: "michael",
  jim: "james", jimmy: "james", jamie: "james",
  joe: "joseph", joey: "joseph",
  tom: "thomas", tommy: "thomas",
  dick: "richard", rick: "richard", ricky: "richard", rich: "richard",
  dan: "daniel", danny: "daniel",
  dave: "david", davey: "david",
  chris: "christopher", topher: "christopher",
  matt: "matthew", matty: "matthew",
  nick: "nicholas",
  tony: "anthony",
  steve: "steven", steven: "stephen",
  greg: "gregory",
  jeff: "jeffrey",
  ken: "kenneth", kenny: "kenneth",
  larry: "lawrence",
  ed: "edward", eddie: "edward", ted: "edward", ned: "edward",
  al: "albert", bert: "albert",
  sam: "samuel", sammy: "samuel",
  ben: "benjamin",
  charlie: "charles", chuck: "charles", chas: "charles",
  pat: "patrick", paddy: "patrick",
  ray: "raymond",
  ron: "ronald", ronnie: "ronald",
  don: "donald", donnie: "donald",
  liz: "elizabeth", beth: "elizabeth", lizzy: "elizabeth", betty: "elizabeth",
  kate: "katherine", katie: "katherine", kathy: "katherine", kat: "katherine",
  jenny: "jennifer", jen: "jennifer",
  angie: "angela",
  becky: "rebecca",
  sue: "susan", susie: "susan", suzy: "susan",
  peggy: "margaret", maggie: "margaret", meg: "margaret",
  mandy: "amanda",
  cindy: "cynthia",
  vicky: "victoria", vicki: "victoria",
  debbie: "deborah", deb: "deborah",
  sandy: "sandra",
  mike2: "miguel",
};

const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "v"]);

/** "Stitt, Brian R." → ["brian","r","stitt"]; handles comma order + suffixes */
export function nameTokens(name: string): string[] {
  let s = name.toLowerCase().trim();
  if (s.includes(",")) {
    const [last, rest] = s.split(",", 2);
    s = `${rest} ${last}`;
  }
  return s
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t && !SUFFIXES.has(t));
}

const canon = (t: string) => NICKNAMES[t] ?? t;

function bigramDice(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const grams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) grams.set(a.slice(i, i + 2), (grams.get(a.slice(i, i + 2)) ?? 0) + 1);
  let hit = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2);
    const n = grams.get(g) ?? 0;
    if (n > 0) { hit++; grams.set(g, n - 1); }
  }
  return (2 * hit) / (a.length - 1 + b.length - 1);
}

const memberFullName = (m: TeamMemberDoc) =>
  `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim();

const memberEmails = (m: TeamMemberDoc) =>
  [m.emailPrimary, m.emailSecondary].filter(Boolean).map((e) => String(e).toLowerCase());

export type MatchConfidence = "exact" | "strong" | "possible" | "none";

export interface MemberCandidate {
  memberId: string;
  name: string;
  email: string;
  /** 0–1 heuristic score */
  score: number;
  confidence: MatchConfidence;
  reason: string;
}

export interface MemberMatchResult {
  matched: MemberCandidate | null;
  candidates: MemberCandidate[];
}

/**
 * Score a member against remote owner identity. Returns null below floor.
 */
function scoreMember(
  m: TeamMemberDoc & { id: string },
  ownerName: string,
  ownerEmail: string,
): MemberCandidate | null {
  const emails = memberEmails(m);
  const full = memberFullName(m);
  const name = full || emails[0] || "";
  if (!name && !emails.length) return null;

  // Exact email — decisive
  if (ownerEmail && emails.includes(ownerEmail.toLowerCase())) {
    return { memberId: m.id, name, email: emails[0] ?? "", score: 1, confidence: "exact", reason: "Email address matches exactly" };
  }

  const rTok = nameTokens(ownerName);
  const nameVariants = [full, ...(m.alternateNames ?? [])]
    .map((v) => v.trim())
    .filter(Boolean);
  if (!rTok.length || !nameVariants.length) {
    // No remote name → try email local-part vs member name/email
    if (ownerEmail) {
      const local = ownerEmail.split("@")[0].replace(/[^a-z]/g, "");
      const hit = emails.some((e) => e.split("@")[0].replace(/[^a-z]/g, "") === local);
      if (hit) return { memberId: m.id, name, email: emails[0] ?? "", score: 0.7, confidence: "possible", reason: "Email address matches" };
    }
    return null;
  }

  const rFirst = rTok[0], rLast = rTok[rTok.length - 1];
  let score = 0, lastScore = 0, firstScore = 0, usedVariant = nameVariants[0];
  for (const variant of nameVariants) {
    const mTok = nameTokens(variant);
    if (!mTok.length) continue;
    const mFirst = mTok[0], mLast = mTok[mTok.length - 1];

    // last name similarity is weighted heaviest — first names vary (nicknames, initials)
    const l = bigramDice(canon(rLast), canon(mLast));
    const f = Math.max(
      bigramDice(canon(rFirst), canon(mFirst)),
      // first-initial match (e.g. "B Stitt", "Brian S.")
      rFirst[0] === mFirst[0] ? 0.6 : 0,
      // swapped order ("Stitt Brian" vs "Brian Stitt")
      bigramDice(canon(rFirst), canon(mLast)),
      bigramDice(canon(rLast), canon(mFirst)),
    );
    const wholeScore = bigramDice(rTok.join(" "), mTok.join(" "));
    let s = Math.max(wholeScore, l * 0.62 + f * 0.38);

    // Email local-part boost: "bstitt@" ≈ "brian stitt" (firstInitial+last)
    if (ownerEmail) {
      const local = ownerEmail.split("@")[0].toLowerCase().replace(/[^a-z]/g, "");
      const compact = (mFirst[0] ?? "") + mLast;
      const compactRev = mLast + (mFirst[0] ?? "");
      if (local === compact || local === compactRev) s = Math.max(s, 0.9);
      else if (local && (local.startsWith(compact.slice(0, 5)) || compact.startsWith(local))) s = Math.max(s, 0.72);
    }
    // Exact full-name hits outrank heuristic scores; admin-declared alternate
    // names outrank those too — a declared alias is decisive in ties like two
    // members who both plausibly match "Jeff Allen".
    const exactHit = nameTokens(variant).join(" ") === rTok.join(" ");
    if (exactHit) s = Math.max(s, variant !== full ? 1.4 : 1.2);
    if (s > score) { score = s; lastScore = l; firstScore = f; usedVariant = variant; }
  }
  const matchedAlias = usedVariant !== nameVariants[0];

  if (score < 0.45) return null;
  const confidence: MatchConfidence = score >= 0.85 ? "strong" : "possible";
  const vTok = nameTokens(usedVariant);
  const vFirst = vTok[0] ?? "";
  const bits: string[] = [];
  if (matchedAlias) bits.push(`alternate name "${usedVariant}"`);
  if (lastScore >= 0.9) bits.push("last name matches");
  else if (lastScore >= 0.6) bits.push("last name similar");
  if (canon(rFirst) === canon(vFirst)) bits.push("first name matches");
  else if (firstScore >= 0.6) bits.push("first name similar/initial");
  if (rFirst !== vFirst && canon(rFirst) === canon(vFirst) && rFirst !== canon(rFirst)) bits.push("nickname variant");
  if (ownerEmail) bits.push("email local-part considered");
  return {
    memberId: m.id,
    name,
    email: emails[0] ?? "",
    score: Math.round(score * 100) / 100,
    confidence,
    reason: bits.join(", ") || "name similarity",
  };
}

/**
 * Strip MDM naming decorations so device displayNames like "OLD Alex Helvey",
 * "Jery Zelaya OLD", "(new) Davis Lough" reduce to the embedded person name.
 */
export function stripDeviceNameDecor(name: string): string {
  return name
    .replace(/\((old|new|retired|spare|decommissioned)\)/gi, " ")
    .replace(/^\s*(old|new)\s*[-_:]?\s+/i, "")
    .replace(/\s+[-_:]?\s*(old|new)\s*$/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Exact-email match when decisive, plus ranked fuzzy candidates (top `limit`,
 * score ≥ 0.45). Deterministic — no AI required.
 */
export function matchRemoteOwner(
  remote: Pick<RemoteAsset, "ownerName" | "ownerEmail">,
  members: (TeamMemberDoc & { id: string })[],
  limit = 5,
): MemberMatchResult {
  const ownerName = remote.ownerName ?? "";
  const ownerEmail = remote.ownerEmail ?? "";
  const candidates = members
    .map((m) => scoreMember(m, ownerName, ownerEmail))
    .filter((c): c is MemberCandidate => c !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  const matched = candidates.find((c) => c.confidence === "exact") ?? null;
  return { matched, candidates };
}

// ---------------------------------------------------------------------------
// AI rerank — Hermes structured call over the top heuristic candidates

const aiSchema = z.object({
  recommendations: z
    .array(
      z.object({
        memberId: z.string(),
        confidence: z.enum(["high", "medium", "low"]),
        reason: z.string(),
      }),
    )
    .max(5),
});

export interface AiRecommendation {
  memberId: string;
  name: string;
  email: string;
  confidence: "high" | "medium" | "low";
  reason: string;
  heuristicScore: number;
}

/**
 * Rank candidates with the platform LLM. Returns null when Hermes is not
 * configured or the call fails — callers should fall back to
 * matchRemoteOwner().candidates.
 */
export async function aiRecommendMembers(
  remote: Pick<RemoteAsset, "provider" | "displayName" | "ownerName" | "ownerEmail">,
  candidates: MemberCandidate[],
  membersById: Map<string, TeamMemberDoc & { id: string }>,
): Promise<AiRecommendation[] | null> {
  if (!candidates.length) return null;
  try {
    const { requestHermesStructured } = await import("@/lib/hermes/client");
    const { data } = await requestHermesStructured({
      systemPrompt:
        "You match device-management owner records to HR team-member records for the same real person. " +
        "Account for 'Last, First' ordering, nicknames, initials, maiden-name differences, typos, and email local-part conventions (firstInitial+lastName). " +
        "Only recommend a member when the evidence plausibly points to the same person — a shared last name alone is not enough. " +
        "Return JSON with a 'recommendations' array of {memberId, confidence, reason} sorted best-first; empty array if none are plausible.",
      messages: [
        {
          role: "user",
          content: JSON.stringify({
            remoteOwner: {
              provider: remote.provider,
              device: remote.displayName,
              ownerName: remote.ownerName ?? null,
              ownerEmail: remote.ownerEmail ?? null,
            },
            candidates: candidates.map((c) => ({ memberId: c.memberId, name: c.name, email: c.email, heuristicScore: c.score })),
          }),
        },
      ],
      schema: aiSchema,
      temperature: 0.1,
      timeoutMs: 20_000,
    });
    const out: AiRecommendation[] = [];
    for (const r of data.recommendations) {
      const member = membersById.get(r.memberId);
      const cand = candidates.find((c) => c.memberId === r.memberId);
      if (!member && !cand) continue;
      out.push({
        memberId: r.memberId,
        name: cand?.name ?? `${member?.firstName ?? ""} ${member?.lastName ?? ""}`.trim(),
        email: cand?.email ?? member?.emailPrimary ?? "",
        confidence: r.confidence,
        reason: r.reason,
        heuristicScore: cand?.score ?? 0,
      });
    }
    return out;
  } catch {
    return null;
  }
}
