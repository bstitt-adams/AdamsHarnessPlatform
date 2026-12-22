"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  collection,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  Timestamp,
} from "@/lib/db/client-shim";
import { auth, db } from "@/lib/firebase";
import { COLLECTIONS } from "@/lib/schema";
import { useUserProfile } from "@/contexts/user-profile-context";
import { BuiltInCalendar, type CalendarEventData } from "@/components/calendar/built-in-calendar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { CalendarDays, Clock, Loader2, Plug } from "lucide-react";
import { showError, showSuccess } from "@/lib/toast";
import { adamsFetch } from "@/lib/adams-harness/client-api";

interface TaskDoc {
  id: string;
  description: string;
  status: string;
  completed: boolean;
  priority: string;
  dueDate: Date | null;
}

interface OutlookEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  timeZone: string;
  location: string;
  isOnlineMeeting: boolean;
}

const parseLocalYmd = (ymd: string): Date => {
  const [y, m, d] = ymd.split("-").map((part) => Number.parseInt(part, 10));
  return new Date(y || 1970, (m || 1) - 1, d || 1, 9, 0, 0, 0);
};

export default function MyCalendarPage() {
  const { linkedTeamMember, profile } = useUserProfile();
  const [tasks, setTasks] = useState<TaskDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [scheduleDates, setScheduleDates] = useState<Record<string, string>>({});
  const [outlookEvents, setOutlookEvents] = useState<OutlookEvent[]>([]);
  const [outlookConnected, setOutlookConnected] = useState<boolean | null>(null);
  const [showOutlook, setShowOutlook] = useState(true);

  // Same ownership resolution as the My Tasks workspace
  const viewedName = linkedTeamMember
    ? `${linkedTeamMember.firstName} ${linkedTeamMember.lastName}`.trim()
    : profile.firstName
      ? `${profile.firstName} ${profile.lastName}`.trim()
      : profile.email || "Current User";
  const currentMemberId = linkedTeamMember?.id || "";
  const currentUid = linkedTeamMember?.firebaseUid || auth?.currentUser?.uid || "";
  const currentEmail = (
    linkedTeamMember?.emailPrimary ||
    profile.email ||
    ""
  ).toLowerCase();

  const loadTasks = useCallback(async () => {
    if (!db) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const snap = await getDocs(collection(db, COLLECTIONS.TRACTION_TODOS));
      const matchesUser = (data: Record<string, unknown>) => {
        const ownerId = String(data.ownerId || data.assigneeId || data.assignedTo || "");
        const ownerName = String(data.ownerName || data.assigneeName || "").toLowerCase();
        const ownerEmail = String(data.ownerEmail || "").toLowerCase();
        if (currentMemberId && ownerId === currentMemberId) return true;
        if (currentUid && ownerId === currentUid) return true;
        if (currentEmail && ownerEmail === currentEmail) return true;
        if (viewedName && ownerName && ownerName === viewedName.toLowerCase()) return true;
        return false;
      };
      const items: TaskDoc[] = [];
      snap.forEach((d) => {
        const data = d.data();
        if (!matchesUser(data)) return;
        const status = String(data.status || "in-progress");
        items.push({
          id: d.id,
          description: String(data.description || "Task"),
          status,
          completed: status === "complete" || data.completed === true,
          priority: String(data.priority || "medium"),
          dueDate: data.dueDate?.toDate ? data.dueDate.toDate() : null,
        });
      });
      setTasks(items);
    } catch {
      showError("Couldn't load your tasks.");
    } finally {
      setLoading(false);
    }
  }, [currentMemberId, currentUid, currentEmail, viewedName]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const loadOutlook = useCallback(async () => {
    try {
      const start = new Date();
      start.setDate(start.getDate() - 120);
      const end = new Date();
      end.setDate(end.getDate() + 240);
      const response = await adamsFetch(
        `/api/calendar/my-events?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`
      );
      if (!response.ok) {
        setOutlookConnected(false);
        return;
      }
      const body = await response.json();
      setOutlookConnected(Boolean(body.connected));
      setOutlookEvents(Array.isArray(body.events) ? body.events : []);
    } catch {
      setOutlookConnected(false);
    }
  }, []);

  useEffect(() => {
    void loadOutlook();
  }, [loadOutlook]);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const events: CalendarEventData[] = useMemo(
    () => [
      ...tasks
        .filter((t) => t.dueDate)
        .map((t) => {
          const overdue = t.dueDate! < today && !t.completed;
          return {
            id: t.id,
            title: t.description,
            description: `Priority: ${t.priority}${t.completed ? " · Completed" : overdue ? " · Overdue" : ""}`,
            startDate: t.dueDate!,
            endDate: new Date(t.dueDate!.getTime() + 60 * 60 * 1000),
            allDay: true,
            type: "todo" as const,
            color: t.completed
              ? "#9ca3af"
              : overdue
                ? "#ef4444"
                : t.priority === "high"
                  ? "#f59e0b"
                  : "#22c55e",
          };
        }),
      ...(showOutlook
        ? outlookEvents.map((e) => ({
            id: `outlook:${e.id}`,
            title: e.title,
            description: `Outlook${e.location ? ` · ${e.location}` : ""}${e.isOnlineMeeting ? " · Teams meeting" : ""}`,
            // Graph calendarView returns naive local dateTimes — parse as local.
            startDate: new Date(e.start.replace(/\.(\d{3})\d+$/, ".$1")),
            endDate: new Date(e.end.replace(/\.(\d{3})\d+$/, ".$1")),
            allDay: false,
            type: "meeting" as const,
            color: "#2563eb",
          }))
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, outlookEvents, showOutlook],
  );

  const handleEventCreate = async (event: Omit<CalendarEventData, "id">) => {
    if (!db) return;
    try {
      await addDoc(collection(db, COLLECTIONS.TRACTION_TODOS), {
        description: event.title,
        mindchukKind: "task",
        ownerId: currentMemberId || currentUid,
        ownerName: viewedName,
        ownerEmail: currentEmail,
        priority: "medium",
        status: "in-progress",
        completed: false,
        pinned: false,
        tags: [],
        dueDate: Timestamp.fromDate(event.startDate),
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
      showSuccess("Task added to your calendar.");
      void loadTasks();
    } catch {
      showError("Couldn't create the task.");
    }
  };

  const handleEventUpdate = async (id: string, updates: Partial<CalendarEventData>) => {
    if (!db || id.startsWith("outlook:")) return;
    try {
      const patch: Record<string, unknown> = { updatedAt: Timestamp.now() };
      if (updates.title) patch.description = updates.title;
      if (updates.startDate) patch.dueDate = Timestamp.fromDate(updates.startDate);
      await updateDoc(doc(db, COLLECTIONS.TRACTION_TODOS, id), patch);
      showSuccess("Task updated.");
      void loadTasks();
    } catch {
      showError("Couldn't update the task.");
    }
  };

  const handleEventDelete = async (id: string) => {
    if (!db || id.startsWith("outlook:")) return;
    try {
      await deleteDoc(doc(db, COLLECTIONS.TRACTION_TODOS, id));
      showSuccess("Task removed.");
      void loadTasks();
    } catch {
      showError("Couldn't remove the task.");
    }
  };

  const toggleComplete = async (task: TaskDoc) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, COLLECTIONS.TRACTION_TODOS, task.id), {
        status: task.completed ? "in-progress" : "complete",
        completed: !task.completed,
        updatedAt: Timestamp.now(),
      });
      void loadTasks();
    } catch {
      showError("Couldn't update the task.");
    }
  };

  const assignDueDate = async (task: TaskDoc) => {
    const value = scheduleDates[task.id];
    if (!db || !value) return;
    try {
      await updateDoc(doc(db, COLLECTIONS.TRACTION_TODOS, task.id), {
        dueDate: Timestamp.fromDate(parseLocalYmd(value)),
        reminderAt: value,
        updatedAt: Timestamp.now(),
      });
      showSuccess("Due date set.");
      void loadTasks();
    } catch {
      showError("Couldn't set the due date.");
    }
  };

  const overdue = tasks
    .filter((t) => t.dueDate && t.dueDate < today && !t.completed)
    .sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime());
  const unscheduled = tasks.filter((t) => !t.dueDate && !t.completed);

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex items-center gap-3">
        <CalendarDays className="h-7 w-7 text-primary" />
        <div>
          <h1 className="text-2xl font-bold">My Calendar</h1>
          <p className="text-sm text-muted-foreground">
            Your tasks by due date — click a day to add one, click a task to edit it.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-md border bg-card px-4 py-2">
        <div className="flex items-center gap-3">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ backgroundColor: "#2563eb" }} />
          <span className="text-sm font-medium">Outlook calendar</span>
          {outlookConnected === null ? (
            <span className="text-xs text-muted-foreground">checking…</span>
          ) : outlookConnected ? (
            <span className="text-xs text-muted-foreground">
              {outlookEvents.length} event{outlookEvents.length === 1 ? "" : "s"} loaded (read-only)
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">not connected</span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {outlookConnected ? (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={showOutlook} onCheckedChange={(v) => setShowOutlook(v === true)} />
              Show events
            </label>
          ) : outlookConnected === false ? (
            <Button size="sm" variant="outline" asChild>
              <a href={`/api/auth/microsoft?userId=${encodeURIComponent(linkedTeamMember?.firebaseUid || linkedTeamMember?.entraOid || auth?.currentUser?.uid || currentUid)}&returnUrl=${encodeURIComponent("/portal/my-calendar")}`}>
                <Plug className="h-3.5 w-3.5 mr-1.5" /> Connect Outlook
              </a>
            </Button>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading your tasks...
        </div>
      ) : (
        <>
          <BuiltInCalendar
            events={events}
            onEventCreate={handleEventCreate}
            onEventUpdate={handleEventUpdate}
            onEventDelete={handleEventDelete}
            showHeader={true}
            defaultView="month"
            className="min-h-[600px]"
          />

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Clock className="h-4 w-4 text-red-500" /> Overdue
                  {overdue.length > 0 && <Badge variant="destructive">{overdue.length}</Badge>}
                </CardTitle>
                <CardDescription>Past due and still open</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {overdue.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing overdue.</p>
                ) : (
                  overdue.map((t) => (
                    <div key={t.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={false}
                        onCheckedChange={() => void toggleComplete(t)}
                      />
                      <span className="flex-1">{t.description}</span>
                      <span className="text-xs text-red-500">
                        {t.dueDate!.toLocaleDateString()}
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Unscheduled tasks</CardTitle>
                <CardDescription>Give these a due date to place them on the calendar</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {unscheduled.length === 0 ? (
                  <p className="text-sm text-muted-foreground">All your tasks have due dates.</p>
                ) : (
                  unscheduled.map((t) => (
                    <div key={t.id} className="flex items-center gap-2 text-sm">
                      <span className="flex-1 truncate">{t.description}</span>
                      <Input
                        type="date"
                        className="w-36 h-8"
                        value={scheduleDates[t.id] || ""}
                        onChange={(e) =>
                          setScheduleDates((prev) => ({ ...prev, [t.id]: e.target.value }))
                        }
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!scheduleDates[t.id]}
                        onClick={() => void assignDueDate(t)}
                      >
                        Set
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
