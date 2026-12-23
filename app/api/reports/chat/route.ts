import { NextRequest } from "next/server";
import { z } from "zod";
import { HttpError } from "@/lib/adams-harness/server-store";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { viewer, failure, json } from "@/lib/documents/server";
import { reportPeople, reportRows } from "@/lib/reports/context";
import { generate } from "@/lib/reports/generate";

async function reporter(req: NextRequest) {
  const v = await viewer(req);
  if (!v.canReport) throw new HttpError(403, "Reports are for supervisors and admins only.");
  return v;
}
export async function GET(req: NextRequest) {
  try {
    return json({ people: await reportPeople(await reporter(req)) });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req: NextRequest) {
  try {
    const v = await reporter(req);
    if (isRateLimited(`reports:${v.uid}`, 12, 60000)) throw new HttpError(429, "Try again in a minute.");
    const { person, month, messages } = z
      .object({
        person: z.string().max(128),
        month: z.string().regex(/^(\d{4}-(0[1-9]|1[0-2]))?$/),
        messages: z
          .array(
            z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(1500) }),
          )
          .min(1)
          .max(12),
      })
      .parse(await req.json());
    return json(await generate(await reportRows(v, person, month), messages));
  } catch (e) {
    return failure(e);
  }
}
