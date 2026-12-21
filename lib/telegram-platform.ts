/**
 * Telegram channel adapter — identity resolution and policy for the private
 * admin bot. All engine logic lives in lib/platform-bot/engine.ts and is
 * shared with the Teams adapter.
 */
import type { Firestore } from "@/lib/db/admin-shim";
import { adminDb } from "@/lib/firebase-admin";
import { platformModules } from "@/lib/telegram-platform-policy";
import {
  applyBotConfirmation, channelCollections, handleBotMessage,
  type BotActor, type BotChannel,
} from "@/lib/platform-bot/engine";

export type TelegramPlatformConfig = {
  enabled?: boolean;
  botToken?: string;
  platformDataEnabled?: boolean;
  platformAdminUid?: string;
  platformAdminTelegramUserId?: string;
};
type Message = { updateId: number; userId: string; chatId: string; text: string };
type Actor = BotActor;

async function actorFor(config: TelegramPlatformConfig, message: Message): Promise<Actor> {
  if (!adminDb) throw new Error("Platform data store is unavailable.");
  if (config.enabled === false || !config.platformDataEnabled || !config.platformAdminUid || !config.platformAdminTelegramUserId ||
      message.userId !== config.platformAdminTelegramUserId || message.chatId !== message.userId) {
    throw new Error("This private platform bot is not linked to your administrator account.");
  }
  // Identity is resolved from platform records only — no Firebase Auth. The
  // admin uid is whatever the sign-in provider issues (Entra OID today).
  const uid = config.platformAdminUid;
  const [profile, byFirebase, byEntra, byAuth] = await Promise.all([
    adminDb.collection("users").doc(uid).get(),
    adminDb.collection("teamMembers").where("firebaseUid", "==", uid).limit(2).get(),
    adminDb.collection("teamMembers").where("entraOid", "==", uid).limit(2).get(),
    adminDb.collection("teamMembers").where("authUid", "==", uid).limit(2).get(),
  ]);
  const seenIds = new Set<string>();
  const memberDocs = [...byFirebase.docs, ...byEntra.docs, ...byAuth.docs].filter((d) => {
    if (seenIds.has(d.id)) return false;
    seenIds.add(d.id);
    return true;
  });
  const members = { size: memberDocs.length, docs: memberDocs }

  const profileData = (profile.data() || {}) as {
    departmentIds?: unknown; role?: string; email?: string; displayName?: string; disabled?: boolean; status?: string;
  };
  if (!profile.exists || profileData.disabled === true || profileData.status === "disabled" ||
      !["admin", "superadmin"].includes(profileData.role || "")) {
    throw new Error("An active linked platform administrator account is required.");
  }
  if (members.size > 1) throw new Error("Administrator team-member linkage is ambiguous.");
  const member = members.docs[0];
  const memberData = member?.data() as {
    firstName?: string; lastName?: string; departmentIds?: unknown; emailPrimary?: string; email?: string;
  } | undefined;
  const userDepartmentIds = Array.isArray(profileData.departmentIds) ? profileData.departmentIds.filter((v: unknown): v is string => typeof v === "string") : [];
  const memberDepartmentIds = Array.isArray(memberData?.departmentIds) ? memberData.departmentIds.filter((v: unknown): v is string => typeof v === "string") : [];
  const memberName = memberData ? [memberData.firstName, memberData.lastName].filter(Boolean).join(" ") : "";
  return { uid, email: (profileData.email || memberData?.emailPrimary || memberData?.email || "").toLowerCase(),
    memberId: member?.id, role: profileData.role || "client",
    departmentIds: [...new Set([...userDepartmentIds, ...memberDepartmentIds])],
    displayName: memberName || profileData.displayName || "Administrator" };
}

const telegramChannel: BotChannel = {
  name: "telegram",
  collections: channelCollections("telegram"),
  // The Telegram bot is a private admin bot — the single actor sees all modules.
  moduleAllowed: () => true,
  verifyConfirm: async ({ tx, db, actor, message }) => {
    const config = (await tx.get(db.collection("platformSecrets").doc("telegram"))).data();
    const profile = (await tx.get(db.collection("users").doc(actor.uid))).data();
    if (!config?.enabled || !config.platformDataEnabled || config.platformAdminUid !== actor.uid ||
        config.platformAdminTelegramUserId !== message.userId || message.userId !== message.conversationId ||
        !["admin", "superadmin"].includes(profile?.role)) throw new Error("An active linked platform administrator account is required.");
    if (message.conversationId !== config.platformAdminTelegramUserId || config.platformAdminTelegramUserId !== message.userId) throw new Error("Private administrator chat required.");
  },
};

export async function applyTelegramConfirmation(db: Firestore, actor: Actor, message: Message, nonce: string, cancel: boolean): Promise<string> {
  return applyBotConfirmation(db, telegramChannel, actor, { id: String(message.updateId), userId: message.userId, conversationId: message.chatId, text: message.text }, nonce, cancel);
}

export async function handleTelegramPlatformMessage(config: TelegramPlatformConfig, message: Message): Promise<string> {
  const actor = await actorFor(config, message);
  return handleBotMessage(adminDb!, telegramChannel, actor, {
    id: String(message.updateId), userId: message.userId, conversationId: message.chatId, text: message.text,
  });
}
