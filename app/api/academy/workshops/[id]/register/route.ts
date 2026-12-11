import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/server-auth";
import { adminDb } from "@/lib/firebase-admin";
import { academyErrorResponse } from "@/lib/academy/route-utils";
import { HttpError } from "@/lib/adams-harness/server-store";
import { Timestamp } from "firebase-admin/firestore";
import { generateICSContent } from "@/lib/calendar-integration";
import { sendPlatformEmail } from "@/lib/microsoft-graph";

const WORKSHOPS = "lms_workshops";
const REGISTRATIONS = "lms_workshop_registrations";

/** POST — register the signed-in user for a workshop; emails an .ics invite. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireUser(request);
    const { id: workshopId } = await params;
    if (!adminDb) return NextResponse.json({ error: "Database service unavailable" }, { status: 503 });

    const workshopRef = adminDb.collection(WORKSHOPS).doc(workshopId);
    let registrationId = "";
    let already = false;

    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(workshopRef);
      if (!snap.exists || snap.data()?.isPublished !== true) {
        throw new HttpError(404, "Workshop not found");
      }
      const workshop = snap.data()!;

      // Dedup check inside the transaction
      const existing = await tx.get(
        adminDb!.collection(REGISTRATIONS)
          .where("userId", "==", actor.uid)
          .where("workshopId", "==", workshopId)
          .limit(1),
      );
      if (!existing.empty) {
        already = true;
        registrationId = existing.docs[0].id;
        return;
      }

      const max = workshop.maxParticipants as number | null;
      const count = (workshop.registrationCount as number) || 0;
      if (max != null && count >= max) {
        throw new HttpError(409, "This workshop is full");
      }
      const deadline = workshop.registrationDeadline as FirebaseFirestore.Timestamp | null;
      if (deadline && deadline.toMillis() < Date.now()) {
        throw new HttpError(409, "Registration is closed for this workshop");
      }

      const regRef = adminDb!.collection(REGISTRATIONS).doc();
      registrationId = regRef.id;
      tx.set(regRef, {
        id: regRef.id,
        userId: actor.uid,
        workshopId,
        registeredAt: Timestamp.now(),
        attended: false,
        attendanceDurationMinutes: null,
        feedbackRating: null,
        feedbackText: null,
        reminderSent: false,
      });
      tx.update(workshopRef, { registrationCount: count + 1 });
    });

    // Send confirmation email with .ics — failures don't fail the registration
    const workshop = (await workshopRef.get()).data();
    let emailed = false;
    if (actor.email && workshop) {
      try {
        const start = (workshop.scheduledStart as FirebaseFirestore.Timestamp | null)?.toDate() ?? new Date();
        const end = (workshop.scheduledEnd as FirebaseFirestore.Timestamp | null)?.toDate()
          ?? new Date(start.getTime() + 60 * 60 * 1000);
        const title = `Adams Workshop: ${workshop.title}`;
        const location = (workshop.meetingUrl as string | null) || "Adams Electric Training Center";
        const description = `${workshop.description || workshop.shortDescription || ""}\n\nInstructor: ${workshop.instructorName || "TBD"}${workshop.meetingUrl ? `\nJoin link: ${workshop.meetingUrl}` : ""}`.trim();
        const ics = generateICSContent({
          title,
          description,
          startDate: start,
          endDate: end,
          location,
          attendees: [actor.email],
          reminders: [1440, 60],
        });
        const startLabel = start.toLocaleString("en-US", { dateStyle: "full", timeStyle: "short", timeZone: "America/New_York" });
        await sendPlatformEmail({
          to: actor.email,
          toName: actor.email,
          subject: `You're registered: ${workshop.title}`,
          html: `
            <div style="font-family:Arial,sans-serif;max-width:560px">
              <h2 style="color:#1e3a5f">Workshop Registration Confirmed</h2>
              <p>Hi,</p>
              <p>You're registered for <strong>${workshop.title}</strong>.</p>
              <table style="border-collapse:collapse;margin:16px 0">
                <tr><td style="padding:6px 12px;color:#666">When</td><td style="padding:6px 12px"><strong>${startLabel} ET</strong></td></tr>
                <tr><td style="padding:6px 12px;color:#666">Instructor</td><td style="padding:6px 12px">${workshop.instructorName || "TBD"}</td></tr>
                ${workshop.meetingUrl ? `<tr><td style="padding:6px 12px;color:#666">Join</td><td style="padding:6px 12px"><a href="${workshop.meetingUrl}">${workshop.meetingUrl}</a></td></tr>` : ""}
              </table>
              <p>Open the attached <strong>workshop.ics</strong> file to add this workshop to your calendar.</p>
              <p style="color:#666;font-size:13px">— Adams University</p>
            </div>`,
          attachments: [{ name: "workshop.ics", contentType: "text/calendar", content: ics }],
        });
        emailed = true;
      } catch (mailErr) {
        console.error("Workshop registration email failed:", mailErr);
      }
    }

    return NextResponse.json({ registrationId, alreadyRegistered: already, emailed });
  } catch (error) {
    return academyErrorResponse(error, "Registration failed");
  }
}
