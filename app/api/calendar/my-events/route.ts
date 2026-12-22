import { NextRequest, NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireUser } from "@/lib/auth/server-auth";
import { getUserGraphClient } from "@/lib/mail/get-user-graph-client";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireUser(request);
    const start = request.nextUrl.searchParams.get("start") || "";
    const end = request.nextUrl.searchParams.get("end") || "";
    if (!Date.parse(start) || !Date.parse(end)) {
      return NextResponse.json(
        { error: "start and end ISO datetimes are required" },
        { status: 400 }
      );
    }

    let client;
    try {
      ({ client } = await getUserGraphClient(actor.uid));
    } catch (error) {
      // No connected Microsoft account or an unrecoverable token issue —
      // report as disconnected so the UI can offer the connect flow.
      return NextResponse.json({
        connected: false,
        events: [],
        reason: error instanceof Error ? error.message : "Microsoft account not connected",
      });
    }

    const response = await client.getCalendarEvents(undefined, start, end, 200);
    if (!response.success) {
      return NextResponse.json(
        { connected: true, events: [], error: response.error },
        { status: 502 }
      );
    }

    const events = (response.data?.value || []).map((event) => ({
      id: event.id || "",
      title: event.subject || "(no title)",
      start: event.start?.dateTime || "",
      end: event.end?.dateTime || "",
      timeZone: event.start?.timeZone || "UTC",
      location: event.location?.displayName || "",
      isOnlineMeeting: Boolean(event.isOnlineMeeting),
      source: "outlook" as const,
    }));
    return NextResponse.json({ connected: true, events });
  } catch (error) {
    if (error instanceof ApiAuthError) return authErrorResponse(error);
    console.error("Outlook events error:", error);
    return NextResponse.json({ error: "Failed to load Outlook events" }, { status: 500 });
  }
}
