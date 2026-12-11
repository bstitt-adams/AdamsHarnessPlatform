import { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { generateICSContent } from "@/lib/calendar-integration";

const WORKSHOPS = "lms_workshops";

/** GET — stream the workshop's .ics calendar file (published workshops only). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!adminDb) return Response.json({ error: "Database service unavailable" }, { status: 503 });

  const snap = await adminDb.collection(WORKSHOPS).doc(id).get();
  const w = snap.data();
  if (!snap.exists || !w || w.isPublished !== true) {
    return Response.json({ error: "Workshop not found" }, { status: 404 });
  }

  const start = w.scheduledStart?.toDate?.() ?? new Date();
  const end = w.scheduledEnd?.toDate?.() ?? new Date(start.getTime() + 60 * 60 * 1000);
  const ics = generateICSContent({
    title: `Adams Workshop: ${w.title}`,
    description: `${w.description || w.shortDescription || ""}\n\nInstructor: ${w.instructorName || "TBD"}${w.meetingUrl ? `\nJoin link: ${w.meetingUrl}` : ""}`.trim(),
    startDate: start,
    endDate: end,
    location: w.meetingUrl || "Adams Electric Training Center",
    reminders: [1440, 60],
  });

  const safeName = (w.slug || `workshop-${id}`).replace(/[^a-zA-Z0-9-_]/g, "-");
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeName}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
