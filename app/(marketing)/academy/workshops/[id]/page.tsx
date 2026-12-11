"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/firebase";
import { doc, getDoc } from "@/lib/db/client-shim";
import { getCurrentUid } from "@/lib/academy/student-api";
import { adamsFetchJson } from "@/lib/adams-harness/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Calendar,
  Clock,
  Users,
  Video,
  MapPin,
  ArrowLeft,
  CalendarPlus,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import type { WorkshopDoc } from "@/lib/firebase-lms";

export default function WorkshopDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [workshop, setWorkshop] = useState<WorkshopDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [registered, setRegistered] = useState(false);

  useEffect(() => {
    if (!db || !id) return;
    getDoc(doc(db, "lms_workshops", id))
      .then((snap) => {
        if (snap.exists() && snap.data().isPublished === true) {
          setWorkshop({ id: snap.id, ...snap.data() } as WorkshopDoc);
        }
      })
      .finally(() => setLoading(false));
  }, [id]);

  const register = async () => {
    const uid = await getCurrentUid();
    if (!uid) {
      router.push(`/sign-in?redirect=/academy/workshops/${id}`);
      return;
    }
    setRegistering(true);
    try {
      const res = await adamsFetchJson<{ alreadyRegistered: boolean; emailed: boolean }>(
        `/api/academy/workshops/${encodeURIComponent(id)}/register`,
        { method: "POST" },
      );
      setRegistered(true);
      toast.success(
        res.alreadyRegistered
          ? "You're already registered for this workshop."
          : res.emailed
            ? "Registered! Check your email for the calendar invite."
            : "Registered! Use Add to Calendar to save it.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Registration failed");
    } finally {
      setRegistering(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
      </div>
    );
  }

  if (!workshop) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white py-12">
        <div className="container max-w-3xl text-center">
          <h1 className="text-2xl font-bold mb-4">Workshop not found</h1>
          <Button asChild variant="outline">
            <Link href="/academy/workshops">
              <ArrowLeft className="h-4 w-4 mr-2" /> Back to Workshops
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  const start = workshop.scheduledStart?.toDate?.() ?? null;
  const end = workshop.scheduledEnd?.toDate?.() ?? null;
  const spotsLeft =
    workshop.maxParticipants != null
      ? workshop.maxParticipants - workshop.registrationCount
      : null;
  const isFull = spotsLeft != null && spotsLeft <= 0;

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white py-12">
      <div className="container max-w-4xl">
        <Button asChild variant="ghost" className="mb-6 text-blue-600">
          <Link href="/academy/workshops">
            <ArrowLeft className="h-4 w-4 mr-2" /> All Workshops
          </Link>
        </Button>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <Badge variant="outline" className="text-blue-600 border-blue-500/50">
                <Video className="h-3 w-3 mr-1" />
                {workshop.workshopType === "live" ? "Live Workshop" : workshop.workshopType}
              </Badge>
              {isFull && <Badge variant="destructive">Full</Badge>}
              {registered && (
                <Badge className="bg-green-600 text-white">
                  <CheckCircle2 className="h-3 w-3 mr-1" /> Registered
                </Badge>
              )}
            </div>
            <CardTitle className="text-3xl">{workshop.title}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            {workshop.thumbnailUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={workshop.thumbnailUrl}
                alt={workshop.title}
                className="w-full aspect-video object-cover rounded-lg"
              />
            )}

            <div className="grid sm:grid-cols-2 gap-4 text-sm">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Calendar className="h-4 w-4 text-blue-500" />
                {start
                  ? start.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
                  : "Date TBD"}
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <Clock className="h-4 w-4 text-blue-500" />
                {start
                  ? `${start.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}${end ? ` – ${end.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}` : " "}`
                  : "Time TBD"}
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <Users className="h-4 w-4 text-blue-500" />
                {spotsLeft != null ? `${spotsLeft} of ${workshop.maxParticipants} spots left` : "Open registration"}
              </div>
              {workshop.instructorName && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <MapPin className="h-4 w-4 text-blue-500" />
                  Instructor: {workshop.instructorName}
                </div>
              )}
            </div>

            {(workshop.description || workshop.shortDescription) && (
              <p className="text-muted-foreground leading-relaxed whitespace-pre-line">
                {workshop.description || workshop.shortDescription}
              </p>
            )}

            {workshop.meetingUrl && registered && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 text-sm">
                <span className="font-medium">Join link: </span>
                <a href={workshop.meetingUrl} className="text-blue-600 underline" target="_blank" rel="noreferrer">
                  {workshop.meetingUrl}
                </a>
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-2">
              <Button
                className="bg-blue-500 hover:bg-blue-600 text-slate-900"
                disabled={registering || isFull}
                onClick={register}
              >
                {registering && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                {registered ? "Registered — Resend Invite" : isFull ? "Workshop Full" : "Register Now"}
              </Button>
              <Button asChild variant="outline" className="text-blue-600 border-blue-500/50">
                <a href={`/api/academy/workshops/${encodeURIComponent(id)}/ics`} download>
                  <CalendarPlus className="h-4 w-4 mr-2" /> Add to Calendar
                </a>
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Registering emails you a confirmation with a calendar file (.ics) — open it to add
              the workshop to Outlook.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
