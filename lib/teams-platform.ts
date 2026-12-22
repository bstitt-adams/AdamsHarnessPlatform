/**
 * Teams channel adapter — per-user identity via Entra OID.
 *
 * Every Teams activity carries from.aadObjectId (the sender's Entra object
 * id), which maps directly to teamMembers.entraOid — no manual linking step.
 * Non-admin senders get the personal (my-*) modules only; admins see the full
 * catalog, same as the Telegram admin bot.
 */
import type { Firestore } from "@/lib/db/admin-shim";
import { adminDb } from "@/lib/firebase-admin";
import { platformModules } from "@/lib/telegram-platform-policy";
import { handleBotMessage, channelCollections, type BotActor, type BotChannel } from "@/lib/platform-bot/engine";

export interface TeamsActivity {
  /** activity.id — dedup key */
  id: string;
  /** from.aadObjectId — Entra OID of the sender */
  aadObjectId: string;
  conversationId: string;
  text: string;
}

const teamsChannel: BotChannel = {
  name: "teams",
  collections: channelCollections("teams"),
  // Personal (my-*) + explicitly all-user modules for everyone; the rest of the catalog is admin-only.
  moduleAllowed: (actor, key) =>
    !!platformModules[key]?.personal || !!platformModules[key]?.allUsers || actor.role === "admin" || actor.role === "superadmin",
};

/**
 * Resolves a Teams sender to a platform actor. uid is the users-doc id when a
 * record exists, else the teamMember's firebaseUid, else the Entra OID itself
 * (any of these may appear as ownerId on personal records).
 */
export async function teamsActorFor(db: Firestore, aadObjectId: string): Promise<BotActor> {
  const [byOidDoc, byOidField, members] = await Promise.all([
    db.collection("users").doc(aadObjectId).get(),
    db.collection("users").where("entraOid", "==", aadObjectId).limit(2).get(),
    db.collection("teamMembers").where("entraOid", "==", aadObjectId).limit(2).get(),
  ]);
  const profileDoc = byOidDoc.exists ? byOidDoc : byOidField.docs[0];
  const profile = (profileDoc?.data() || {}) as {
    role?: string; email?: string; displayName?: string; disabled?: boolean; status?: string; departmentIds?: unknown;
  };
  if (profileDoc && (profile.disabled === true || profile.status === "disabled")) {
    throw new Error("Your platform account is disabled.");
  }
  if (members.size > 1) throw new Error("Team-member linkage is ambiguous — an administrator must resolve your account.");
  const member = members.docs[0];
  const memberData = (member?.data() || {}) as {
    firstName?: string; lastName?: string; emailPrimary?: string; email?: string;
    firebaseUid?: string; departmentIds?: unknown; status?: string;
  };
  if (!profileDoc && !member) {
    throw new Error("Your Teams account isn't linked to an Adams Platform profile yet — ask an administrator to set entraOid on your team member record.");
  }
  const email = (profile.email || memberData.emailPrimary || memberData.email || "").toLowerCase();
  const memberName = [memberData.firstName, memberData.lastName].filter(Boolean).join(" ");
  const departmentIds = [
    ...(Array.isArray(profile.departmentIds) ? profile.departmentIds : []),
    ...(Array.isArray(memberData.departmentIds) ? memberData.departmentIds : []),
  ].filter((v: unknown): v is string => typeof v === "string");
  return {
    uid: profileDoc?.id || memberData.firebaseUid || aadObjectId,
    memberId: member?.id,
    email,
    role: profile.role || "team",
    departmentIds: [...new Set(departmentIds)],
    displayName: memberName || profile.displayName || email || "Teammate",
  };
}

export async function handleTeamsPlatformMessage(config: { enabled?: boolean; platformDataEnabled?: boolean }, activity: TeamsActivity): Promise<string> {
  if (!adminDb) throw new Error("Platform data store is unavailable.");
  if (config.enabled === false || config.platformDataEnabled === false) {
    throw new Error("The Teams platform bot is not enabled.");
  }
  const actor = await teamsActorFor(adminDb, activity.aadObjectId);
  return handleBotMessage(adminDb, teamsChannel, actor, {
    id: activity.id, userId: activity.aadObjectId, conversationId: activity.conversationId, text: activity.text,
  });
}
