import type { NextRequest } from "next/server";
import { Timestamp } from "@/lib/db/admin-shim";
import { getDb, HttpError } from "@/lib/adams-harness/server-store";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import type { AuthenticatedActor } from "@/lib/auth/server-auth";
import { COLLECTIONS } from "@/lib/schema";
import { resolveSettings, settingsSchema, utcDay, type WearableSettings } from "./policy";
import {
  DEVICE_TOKEN_TTL_MS,
  PAIR_CODE_TTL_MS,
  hashSecret,
  isDeviceToken,
  newDeviceToken,
  newPairCode,
  normalizePairCode,
} from "./tokens";

export type DeviceKind = "blade" | "g2";

export type WearableDevice = {
  /** sha256 of the device token. */
  id: string;
  name: string;
  kind: DeviceKind;
  ownerUid: string;
  ownerEmail: string;
  status: "active" | "revoked";
  createdAtMs: number;
  expiresAtMs: number;
  lastSeenAtMs: number;
};

export type DraftTurn = { text: string; runId?: string; status?: string; output?: string };

export type WearableDraft = {
  id: string;
  deviceId: string;
  ownerUid: string;
  agent: "devin" | "hermes";
  text: string;
  title: string;
  status: "pending" | "starting" | "confirmed" | "failed";
  /** UTC day the draft was created; the daily cap and the Hermes list key on it. */
  day: string;
  createdAtMs: number;
  updatedAtMs: number;
  expiresAtMs: number;
  /** Devin session id, once confirmed. */
  sessionId?: string;
  /** Hermes turns, oldest first. */
  turns?: DraftTurn[];
};

const DRAFT_TTL_MS = 10 * 60_000;
const SETTINGS_DOC = ["platformSettings", "global"] as const;

export async function getSettings(): Promise<WearableSettings> {
  const snap = await getDb().collection(SETTINGS_DOC[0]).doc(SETTINGS_DOC[1]).get();
  return resolveSettings(snap.data()?.wearables);
}

export async function saveSettings(input: unknown): Promise<WearableSettings> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "Invalid wearables settings");
  await getDb().collection(SETTINGS_DOC[0]).doc(SETTINGS_DOC[1]).set({ wearables: parsed.data }, { merge: true });
  return parsed.data;
}

export function clientIp(request: NextRequest): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
}

/**
 * Authenticates a paired device. Every wearables route except /pair starts
 * here, so the kill switch, expiry and revocation apply uniformly.
 */
export async function requireDevice(
  request: NextRequest,
): Promise<{ device: WearableDevice; settings: WearableSettings }> {
  const token = (request.headers.get("authorization") || "").match(/^Bearer\s+(\S+)\s*$/i)?.[1] ?? "";
  if (!isDeviceToken(token)) throw new HttpError(401, "Device not paired");
  const id = hashSecret(token);
  if (isRateLimited(`wearable:${id}`, 120, 60_000)) throw new HttpError(429, "Too many requests");

  const ref = getDb().collection(COLLECTIONS.WEARABLE_DEVICES).doc(id);
  const snap = await ref.get();
  const device = snap.exists ? ({ id, ...snap.data() } as WearableDevice) : null;
  const now = Date.now();
  if (!device || device.status !== "active" || device.expiresAtMs <= now) {
    throw new HttpError(401, "Device not paired");
  }
  const settings = await getSettings();
  if (!settings.enabled) throw new HttpError(403, "Wearables are disabled");
  if (now - device.lastSeenAtMs > 60_000) await ref.update({ lastSeenAtMs: now });
  return { device, settings };
}

export async function createPairing(actor: Pick<AuthenticatedActor, "uid" | "email">): Promise<{
  code: string;
  expiresAtMs: number;
}> {
  const code = newPairCode();
  const expiresAtMs = Date.now() + PAIR_CODE_TTL_MS;
  await getDb().collection(COLLECTIONS.WEARABLE_PAIRINGS).doc(hashSecret(code)).set({
    ownerUid: actor.uid,
    ownerEmail: actor.email,
    used: false,
    expiresAtMs,
    createdAt: Timestamp.now(),
  });
  return { code, expiresAtMs };
}

/** Single-use: the code is consumed in a transaction before a token is issued. */
export async function redeemPairing(input: { code: string; kind: DeviceKind; name: string }): Promise<{
  token: string;
  device: WearableDevice;
}> {
  const invalid = new HttpError(401, "Invalid or expired pairing code");
  const code = normalizePairCode(input.code);
  if (!code) throw invalid;
  if (!(await getSettings()).enabled) throw new HttpError(403, "Wearables are disabled");

  const db = getDb();
  const pairingRef = db.collection(COLLECTIONS.WEARABLE_PAIRINGS).doc(hashSecret(code));
  const owner = await db.runTransaction(async (tx) => {
    const snap = await tx.get(pairingRef);
    const data = snap.data() as { ownerUid: string; ownerEmail: string; used: boolean; expiresAtMs: number } | undefined;
    if (!data || data.used || data.expiresAtMs <= Date.now()) return null;
    tx.update(pairingRef, { used: true });
    return { ownerUid: data.ownerUid, ownerEmail: data.ownerEmail };
  });
  if (!owner) throw invalid;

  // One active device per kind: pairing a replacement revokes the old one.
  const devices = db.collection(COLLECTIONS.WEARABLE_DEVICES);
  const existing = await devices.where("kind", "==", input.kind).get();
  for (const doc of existing.docs) {
    if (doc.data()?.status === "active") await devices.doc(doc.id).update({ status: "revoked" });
  }

  const token = newDeviceToken();
  const now = Date.now();
  const device: WearableDevice = {
    id: hashSecret(token),
    name: input.name,
    kind: input.kind,
    ...owner,
    status: "active",
    createdAtMs: now,
    expiresAtMs: now + DEVICE_TOKEN_TTL_MS,
    lastSeenAtMs: now,
  };
  const { id, ...data } = device;
  await devices.doc(id).set(data);
  await logEvent(device, "paired");
  return { token, device };
}

export async function listDevices(): Promise<WearableDevice[]> {
  const snap = await getDb().collection(COLLECTIONS.WEARABLE_DEVICES).get();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as WearableDevice)
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function revokeDevice(id: string): Promise<void> {
  const ref = getDb().collection(COLLECTIONS.WEARABLE_DEVICES).doc(id);
  if (!(await ref.get()).exists) throw new HttpError(404, "Device not found");
  await ref.update({ status: "revoked" });
}

export async function logEvent(
  device: Pick<WearableDevice, "id" | "kind" | "ownerUid">,
  action: string,
  meta: Record<string, string | number | boolean> = {},
): Promise<void> {
  try {
    await getDb().collection(COLLECTIONS.WEARABLE_EVENTS).add({
      // The token hash is a credential verifier; the log keeps a short prefix only.
      deviceId: device.id.slice(0, 12),
      deviceKind: device.kind,
      ownerUid: device.ownerUid,
      action,
      ...meta,
      createdAtMs: Date.now(),
      createdAt: Timestamp.now(),
    });
  } catch (error) {
    console.error("Wearable audit log failed", { action, errorType: error instanceof Error ? error.name : "unknown" });
  }
}

export async function listEvents(limit = 50): Promise<Record<string, unknown>[]> {
  const snap = await getDb().collection(COLLECTIONS.WEARABLE_EVENTS).orderBy("createdAtMs", "desc").limit(limit).get();
  return snap.docs.map((d) => {
    const data = { ...d.data() };
    delete data.createdAt;
    return { id: d.id, ...data };
  });
}

// ----- drafts -----------------------------------------------------------------

const drafts = () => getDb().collection(COLLECTIONS.WEARABLE_DRAFTS);

export async function createDraft(
  device: WearableDevice,
  input: { agent: "devin" | "hermes"; text: string; title: string },
): Promise<WearableDraft> {
  const now = Date.now();
  const data: Omit<WearableDraft, "id"> = {
    deviceId: device.id,
    ownerUid: device.ownerUid,
    agent: input.agent,
    text: input.text,
    title: input.title,
    status: "pending",
    day: utcDay(new Date(now)),
    createdAtMs: now,
    updatedAtMs: now,
    expiresAtMs: now + DRAFT_TTL_MS,
  };
  const ref = await drafts().add(data);
  return { id: ref.id, ...data };
}

/** A draft is only visible to the owner it was created for. */
export async function getDraft(device: WearableDevice, id: string): Promise<WearableDraft> {
  const snap = await drafts().doc(id).get();
  const draft = snap.exists ? ({ id, ...snap.data() } as WearableDraft) : null;
  if (!draft || draft.ownerUid !== device.ownerUid) throw new HttpError(404, "Draft not found");
  return draft;
}

export async function updateDraft(id: string, patch: Partial<Omit<WearableDraft, "id">>): Promise<void> {
  await drafts().doc(id).update({ ...patch, updatedAtMs: Date.now() });
}

/**
 * Moves a pending draft to "starting" exactly once, so a double tap cannot
 * start two paid sessions. Returns the draft as it was before the claim.
 */
export async function claimDraft(device: WearableDevice, id: string): Promise<WearableDraft> {
  const ref = drafts().doc(id);
  return getDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const draft = snap.exists ? ({ id, ...snap.data() } as WearableDraft) : null;
    if (!draft || draft.ownerUid !== device.ownerUid) throw new HttpError(404, "Draft not found");
    if (draft.status === "pending") {
      if (draft.expiresAtMs <= Date.now()) throw new HttpError(410, "Draft expired");
      tx.update(ref, { status: "starting", updatedAtMs: Date.now() });
    }
    return draft;
  });
}

/** Drafts created today or yesterday (UTC) for this owner, newest first. */
export async function recentDrafts(ownerUid: string, now = new Date()): Promise<WearableDraft[]> {
  const days = [utcDay(now), utcDay(new Date(now.getTime() - 86_400_000))];
  const snap = await drafts().where("day", "in", days).get();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as WearableDraft)
    .filter((d) => d.ownerUid === ownerUid)
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

/** Sessions and runs started (or being started) from glasses today. */
export function startedToday(all: WearableDraft[], now = new Date()): number {
  const today = utcDay(now);
  return all.filter((d) => d.day === today && (d.status === "starting" || d.status === "confirmed")).length;
}
