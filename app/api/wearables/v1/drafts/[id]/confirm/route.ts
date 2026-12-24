import type { NextRequest } from "next/server";
import { HttpError } from "@/lib/adams-harness/server-store";
import { preflight, respond, viewport } from "@/lib/wearables/http";
import { sessionIdSchema } from "@/lib/wearables/policy";
import { confirmDraft } from "@/lib/wearables/service";
import { requireDevice } from "@/lib/wearables/store";

export const OPTIONS = preflight;

/** POST /api/wearables/v1/drafts/{id}/confirm — start the staged Devin session or Hermes run. */
export function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return respond(request, async () => {
    const { device, settings } = await requireDevice(request);
    const id = sessionIdSchema.safeParse((await params).id);
    if (!id.success) throw new HttpError(404, "Draft not found");
    return confirmDraft(device, settings, id.data, viewport(request).cols);
  });
}
