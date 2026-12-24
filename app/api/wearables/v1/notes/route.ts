import type { NextRequest } from "next/server";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { getDb, HttpError } from "@/lib/adams-harness/server-store";
import { Timestamp } from "@/lib/db/admin-shim";
import { COLLECTIONS } from "@/lib/schema";
import { preflight, readJson, respond } from "@/lib/wearables/http";
import { noteSchema, titleFrom } from "@/lib/wearables/policy";
import { logEvent, requireDevice } from "@/lib/wearables/store";

export const OPTIONS = preflight;

/** POST /api/wearables/v1/notes — save a dictated note as a planned Platform Development task. */
export function POST(request: NextRequest) {
  return respond(request, async () => {
    const { device } = await requireDevice(request);
    if (isRateLimited(`wearable-write:${device.id}`, 10, 60_000)) throw new HttpError(429, "Too many requests");
    const { text } = await readJson(request, noteSchema);
    const now = Timestamp.now();
    const ref = await getDb().collection(COLLECTIONS.PLATFORM_DEV_TASKS).add({
      title: titleFrom(text),
      description: text,
      category: "Other",
      systemsAffected: [],
      status: "planned",
      hoursSpent: 0,
      taskDate: now,
      createdByUid: device.ownerUid,
      createdByName: `${device.ownerEmail || "Admin"} (glasses)`,
      createdAt: now,
      updatedAt: now,
    });
    await logEvent(device, "note", { taskId: ref.id, chars: text.length });
    return { id: ref.id, title: titleFrom(text) };
  });
}
