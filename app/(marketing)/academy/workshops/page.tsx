"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Calendar,
  Clock,
  Users,
  Video,
  Play,
  ArrowRight,
  CalendarPlus,
  Loader2,
} from "lucide-react";
import { getWorkshops, type WorkshopDoc } from "@/lib/firebase-lms";

export default function WorkshopsPage() {
  const [workshops, setWorkshops] = useState<WorkshopDoc[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getWorkshops({ isPublished: true })
      .then(setWorkshops)
      .catch((e) => console.error("Failed to load workshops:", e))
      .finally(() => setLoading(false));
  }, []);

  const now = Date.now();
  const upcoming = workshops
    .filter((w) => w.workshopType !== "recorded" && (w.scheduledStart?.toDate?.().getTime() ?? 0) >= now)
    .sort((a, b) => (a.scheduledStart?.toMillis?.() ?? 0) - (b.scheduledStart?.toMillis?.() ?? 0));
  const recorded = workshops
    .filter((w) => w.workshopType === "recorded" || (w.scheduledStart?.toDate?.().getTime() ?? Infinity) < now)
    .sort((a, b) => (b.scheduledStart?.toMillis?.() ?? 0) - (a.scheduledStart?.toMillis?.() ?? 0));

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white py-12">
      <div className="container">
        {/* Header */}
        <div className="mb-12">
          <h1 className="text-4xl font-bold mb-4">Workshops</h1>
          <p className="text-muted-foreground text-lg max-w-3xl">
            Join live, interactive workshops led by Adams Electric. Get hands-on guidance,
            ask questions in real-time, and connect with fellow professionals in the field.
          </p>
        </div>

        {loading ? (
          <div className="flex justify-center py-24">
            <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
          </div>
        ) : workshops.length === 0 ? (
          <div className="text-center py-24 border-2 border-dashed rounded-2xl">
            <Calendar className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
            <h2 className="text-xl font-semibold mb-2">No workshops scheduled yet</h2>
            <p className="text-muted-foreground max-w-md mx-auto">
              New live sessions are announced here as they're scheduled. Check back soon.
            </p>
          </div>
        ) : (
          <Tabs defaultValue="upcoming" className="space-y-8">
            <TabsList>
              <TabsTrigger value="upcoming">Upcoming Workshops ({upcoming.length})</TabsTrigger>
              <TabsTrigger value="recorded">Past &amp; Recorded ({recorded.length})</TabsTrigger>
            </TabsList>

            {/* Upcoming Workshops */}
            <TabsContent value="upcoming" className="space-y-6">
              {upcoming.length === 0 ? (
                <div className="text-center py-16 border-2 border-dashed rounded-2xl">
                  <Calendar className="h-10 w-10 mx-auto mb-3 text-muted-foreground" />
                  <p className="text-muted-foreground">No upcoming workshops right now.</p>
                </div>
              ) : (
                upcoming.map((workshop) => {
                  const start = workshop.scheduledStart?.toDate?.() ?? null;
                  const end = workshop.scheduledEnd?.toDate?.() ?? null;
                  const spotsLeft =
                    workshop.maxParticipants != null
                      ? workshop.maxParticipants - workshop.registrationCount
                      : null;
                  return (
                    <Card key={workshop.id} className="overflow-hidden">
                      <div className="flex flex-col md:flex-row">
                        {/* Date sidebar */}
                        <div className="bg-blue-500 text-white p-6 md:w-48 flex flex-col items-center justify-center text-center">
                          <div className="text-sm font-medium opacity-90">
                            {start?.toLocaleDateString("en-US", { month: "short" }) ?? "TBD"}
                          </div>
                          <div className="text-4xl font-bold">
                            {start?.getDate() ?? "—"}
                          </div>
                          <div className="text-sm opacity-90">
                            {start?.getFullYear() ?? ""}
                          </div>
                        </div>

                        {/* Content */}
                        <div className="flex-1 p-6">
                          <div className="flex flex-wrap items-center gap-2 mb-2">
                            <Badge variant="outline" className="text-blue-600 border-blue-500/50">
                              <Video className="h-3 w-3 mr-1" />
                              {workshop.workshopType === "live" ? "Live Workshop" : workshop.workshopType}
                            </Badge>
                            {spotsLeft != null && spotsLeft <= 0 && (
                              <Badge variant="destructive">Full</Badge>
                            )}
                          </div>
                          <h3 className="text-xl font-bold mb-2">
                            <Link href={`/academy/workshops/${workshop.id}`} className="hover:text-blue-600 transition-colors">
                              {workshop.title}
                            </Link>
                          </h3>
                          <p className="text-muted-foreground mb-4">
                            {workshop.shortDescription || workshop.description}
                          </p>

                          <div className="flex flex-wrap gap-4 text-sm text-muted-foreground mb-4">
                            <div className="flex items-center gap-1">
                              <Clock className="h-4 w-4" />
                              {start
                                ? `${start.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}${end ? ` - ${end.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}` : ""}`
                                : "Time TBD"}
                            </div>
                            <div className="flex items-center gap-1">
                              <Users className="h-4 w-4" />
                              {spotsLeft != null ? `${spotsLeft} of ${workshop.maxParticipants} spots left` : "Open registration"}
                            </div>
                            {workshop.instructorName && (
                              <div className="flex items-center gap-1">
                                <span className="font-medium text-blue-600">{workshop.instructorName}</span>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-4">
                            <Button className="bg-blue-500 hover:bg-blue-600 text-slate-900" asChild>
                              <Link href={`/academy/workshops/${workshop.id}`}>
                                {spotsLeft != null && spotsLeft <= 0 ? "View Details" : "Register Now"}
                              </Link>
                            </Button>
                            <Button asChild variant="ghost" className="text-blue-600">
                              <a href={`/api/academy/workshops/${workshop.id}/ics`} download>
                                <CalendarPlus className="h-4 w-4 mr-1" /> Add to Calendar
                              </a>
                            </Button>
                          </div>
                        </div>
                      </div>
                    </Card>
                  );
                })
              )}
            </TabsContent>

            {/* Recorded Workshops */}
            <TabsContent value="recorded">
              {recorded.length === 0 ? (
            
                <div className="text-center py-16 border-2 border-dashed rounded-2xl">
                  <Play className="h-10 w-10 mx-auto mb-3 text-muted-foreground" />
                  <p className="text-muted-foreground">No recorded workshops yet.</p>
                </div>
              ) : (
                <div className="grid md:grid-cols-2 gap-6">
                  {recorded.map((workshop) => {
                    const start = workshop.scheduledStart?.toDate?.() ?? null;
                    return (
                      <Link key={workshop.id} href={`/academy/workshops/${workshop.id}`}>
                        <Card className="group hover:shadow-lg transition-shadow h-full">
                          <div className="aspect-video bg-slate-200 relative overflow-hidden">
                            {workshop.thumbnailUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={workshop.thumbnailUrl}
                                alt={workshop.title}
                                className="absolute inset-0 w-full h-full object-cover"
                              />
                            ) : (
                              <div className="absolute inset-0 bg-gradient-to-br from-blue-500/20 to-slate-900/40" />
                            )}
                            <div className="absolute inset-0 flex items-center justify-center">
                              <div className="w-14 h-14 rounded-full bg-white/90 flex items-center justify-center group-hover:scale-110 transition-transform">
                                <Play className="h-6 w-6 text-blue-600 ml-1" />
                              </div>
                            </div>
                            <Badge className="absolute top-3 left-3 bg-slate-900/80 text-white">
                              Recorded
                            </Badge>
                          </div>
                          <CardHeader className="pb-2">
                            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
                              <span>{start?.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</span>
                            </div>
                            <CardTitle className="text-lg">{workshop.title}</CardTitle>
                          </CardHeader>
                          <CardContent>
                            <p className="text-sm text-muted-foreground mb-4">
                              {workshop.shortDescription || workshop.description}
                            </p>
                            <div className="flex items-center gap-1 text-sm text-muted-foreground">
                              <Users className="h-4 w-4" />
                              {workshop.registrationCount} registered
                            </div>
                          </CardContent>
                        </Card>
                      </Link>
                    );
                  })}
                </div>
              )}
            </TabsContent>
          </Tabs>
        )}

        {/* CTA */}
        <div className="mt-16 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 rounded-2xl p-8 md:p-12 text-center text-white">
          <h2 className="text-2xl md:text-3xl font-bold mb-4">
            Get Unlimited Workshop Access
          </h2>
          <p className="text-gray-300 mb-6 max-w-2xl mx-auto">
            Adams Builder and Adams Master members get priority registration and unlimited access
            to all live and recorded workshops.
          </p>
          <Button size="lg" className="bg-blue-500 hover:bg-blue-600 text-slate-900" asChild>
            <Link href="/academy#pricing">
              View Membership Options
              <ArrowRight className="ml-2 h-5 w-5" />
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
