"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Timer,
  Play,
  Loader2,
  Plus,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";

type FireTs = { _seconds?: number; seconds?: number } | null | undefined;

interface CronJob {
  id: string;
  key: string;
  name: string;
  description?: string;
  endpoint: string;
  intervalMinutes: number;
  enabled: boolean;
  nextRunAt?: FireTs;
  lastRunAt?: FireTs;
  lastStatus?: "success" | "error" | "skipped" | null;
  lastError?: string;
  lastRunSummary?: string;
  runningSince?: FireTs;
  runCount?: number;
  consecutiveFailures?: number;
}

interface SyncRun {
  id: string;
  job: string;
  startedAt?: FireTs;
  finishedAt?: FireTs;
  status: string;
  httpStatus?: number;
  summary?: string;
  triggeredBy?: string;
}

const tsDate = (t: FireTs): Date | null => {
  const s = t?._seconds ?? t?.seconds;
  return typeof s === "number" ? new Date(s * 1000) : null;
};

const relTime = (t: FireTs): string => {
  const d = tsDate(t);
  if (!d) return "never";
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
};

const fmtNext = (t: FireTs): string => {
  const d = tsDate(t);
  if (!d) return "—";
  const mins = Math.round((d.getTime() - Date.now()) / 60000);
  if (mins <= 0) return "due now";
  if (mins < 60) return `in ${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `in ${hrs}h`;
  return `in ${Math.floor(hrs / 24)}d`;
};

const fmtInterval = (m: number): string => {
  if (m < 60) return `every ${m}m`;
  if (m % 1440 === 0) return `daily`;
  if (m % 60 === 0) return `every ${m / 60}h`;
  return `every ${m}m`;
};

export default function CronManagerPage() {
  const [jobs, setJobs] = useState<CronJob[]>([]);
  const [runs, setRuns] = useState<SyncRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [intervalDrafts, setIntervalDrafts] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({
    key: "",
    name: "",
    endpoint: "",
    intervalMinutes: "60",
    description: "",
  });

  const authedFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      const token = await auth?.currentUser?.getIdToken();
      if (!token) throw new Error("Not signed in");
      return fetch(url, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, ...(init?.headers || {}) },
      });
    },
    [],
  );

  const load = useCallback(async () => {
    try {
      const res = await authedFetch("/api/admin/cron-jobs");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Load failed");
      setJobs(data.jobs || []);
      setRuns(data.runs || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load jobs");
    } finally {
      setLoading(false);
    }
  }, [authedFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  const patchJob = async (id: string, body: Record<string, unknown>) => {
    setBusyId(id);
    try {
      const res = await authedFetch(`/api/admin/cron-jobs/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Update failed");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  };

  const runNow = async (job: CronJob) => {
    setBusyId(job.id);
    try {
      const res = await authedFetch(`/api/admin/cron-jobs/${job.id}/run`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(`${job.name}: ${data.reason || data.error || "run failed"}`);
      } else {
        toast.success(`${job.name} finished (${data.status})`);
      }
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Run failed");
    } finally {
      setBusyId(null);
    }
  };

  const addJob = async () => {
    try {
      const res = await authedFetch("/api/admin/cron-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: addForm.key.trim(),
          name: addForm.name.trim(),
          endpoint: addForm.endpoint.trim(),
          intervalMinutes: Number(addForm.intervalMinutes),
          description: addForm.description.trim(),
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Create failed");
      toast.success("Job registered");
      setAddOpen(false);
      setAddForm({ key: "", name: "", endpoint: "", intervalMinutes: "60", description: "" });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Create failed");
    }
  };

  const jobRuns = useMemo(() => {
    const map: Record<string, SyncRun[]> = {};
    for (const r of runs) (map[r.job] ||= []).push(r);
    return map;
  }, [runs]);

  if (loading) {
    return (
      <div className="flex justify-center p-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Timer className="h-6 w-6 text-primary" />
            Cron Manager
          </h1>
          <p className="text-sm text-muted-foreground">
            Scheduled jobs registry — the dispatcher tick runs due jobs.
          </p>
        </div>
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus className="mr-2 h-4 w-4" />
              Register Job
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Register a cron job</DialogTitle>
              <DialogDescription>
                Point at an existing /api route. The dispatcher calls it with
                the CRON_SECRET bearer.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Key</Label>
                  <Input
                    value={addForm.key}
                    onChange={(e) => setAddForm({ ...addForm, key: e.target.value })}
                    placeholder="weekly-digest"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Interval (minutes)</Label>
                  <Input
                    type="number"
                    min={5}
                    value={addForm.intervalMinutes}
                    onChange={(e) =>
                      setAddForm({ ...addForm, intervalMinutes: e.target.value })
                    }
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Name</Label>
                <Input
                  value={addForm.name}
                  onChange={(e) => setAddForm({ ...addForm, name: e.target.value })}
                  placeholder="Weekly digest"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Endpoint path</Label>
                <Input
                  value={addForm.endpoint}
                  onChange={(e) =>
                    setAddForm({ ...addForm, endpoint: e.target.value })
                  }
                  placeholder="/api/cron/weekly-digest"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Description</Label>
                <Input
                  value={addForm.description}
                  onChange={(e) =>
                    setAddForm({ ...addForm, description: e.target.value })
                  }
                  placeholder="Optional"
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => void addJob()}>Register</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Registered Jobs ({jobs.length})</CardTitle>
          <CardDescription>
            Every scheduled endpoint, its cadence, and its last outcome.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {jobs.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No jobs registered yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-6"></TableHead>
                  <TableHead>Job</TableHead>
                  <TableHead>Schedule</TableHead>
                  <TableHead>Enabled</TableHead>
                  <TableHead>Last Run</TableHead>
                  <TableHead>Next</TableHead>
                  <TableHead>Failures</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((job) => (
                  <>
                    <TableRow key={job.id}>
                      <TableCell>
                        <button
                          onClick={() =>
                            setExpanded((p) => ({ ...p, [job.id]: !p[job.id] }))
                          }
                        >
                          {expanded[job.id] ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </button>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{job.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {job.endpoint}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Input
                            className="h-7 w-20 text-xs"
                            value={intervalDrafts[job.id] ?? String(job.intervalMinutes)}
                            onChange={(e) =>
                              setIntervalDrafts((p) => ({
                                ...p,
                                [job.id]: e.target.value,
                              }))
                            }
                          />
                          <span className="text-xs text-muted-foreground">
                            min · {fmtInterval(Number(intervalDrafts[job.id] ?? job.intervalMinutes))}
                          </span>
                          {intervalDrafts[job.id] !== undefined &&
                            Number(intervalDrafts[job.id]) !== job.intervalMinutes && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                disabled={busyId === job.id}
                                onClick={() =>
                                  void patchJob(job.id, {
                                    intervalMinutes: Number(intervalDrafts[job.id]),
                                  }).then(() =>
                                    setIntervalDrafts((p) => {
                                      const n = { ...p };
                                      delete n[job.id];
                                      return n;
                                    }),
                                  )
                                }
                              >
                                Save
                              </Button>
                            )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant={job.enabled ? "default" : "outline"}
                          className="h-7 px-3 text-xs"
                          disabled={busyId === job.id}
                          onClick={() => void patchJob(job.id, { enabled: !job.enabled })}
                        >
                          {job.enabled ? "On" : "Off"}
                        </Button>
                      </TableCell>
                      <TableCell>
                        {job.lastStatus === "success" && (
                          <Badge variant="secondary" className="text-xs gap-1">
                            <CheckCircle2 className="h-3 w-3 text-green-600" />
                            ok · {relTime(job.lastRunAt)}
                          </Badge>
                        )}
                        {job.lastStatus === "error" && (
                          <Badge variant="destructive" className="text-xs gap-1">
                            <XCircle className="h-3 w-3" />
                            failed · {relTime(job.lastRunAt)}
                          </Badge>
                        )}
                        {job.lastStatus === "skipped" && (
                          <Badge variant="outline" className="text-xs">
                            skipped · {relTime(job.lastRunAt)}
                          </Badge>
                        )}
                        {!job.lastStatus && (
                          <span className="text-xs text-muted-foreground">never</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {job.enabled ? fmtNext(job.nextRunAt) : "—"}
                      </TableCell>
                      <TableCell>
                        {(job.consecutiveFailures ?? 0) > 0 ? (
                          <Badge variant="destructive" className="text-xs gap-1">
                            <AlertTriangle className="h-3 w-3" />
                            {job.consecutiveFailures}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">0</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          disabled={busyId === job.id}
                          onClick={() => void runNow(job)}
                        >
                          {busyId === job.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>
                              <Play className="mr-1 h-3.5 w-3.5" /> Run
                            </>
                          )}
                        </Button>
                      </TableCell>
                    </TableRow>
                    {expanded[job.id] && (
                      <TableRow key={`${job.id}-runs`}>
                        <TableCell colSpan={8} className="bg-muted/30">
                          <div className="px-2 py-2 space-y-1">
                            {job.lastError && (
                              <p className="text-xs text-destructive">
                                Last error: {job.lastError}
                              </p>
                            )}
                            {(jobRuns[job.key] || []).length === 0 ? (
                              <p className="text-xs text-muted-foreground">
                                No runs recorded yet.
                              </p>
                            ) : (
                              (jobRuns[job.key] || []).slice(0, 8).map((r) => (
                                <div
                                  key={r.id}
                                  className="flex items-center gap-3 text-xs"
                                >
                                  <Badge
                                    variant={
                                      r.status === "success" ? "secondary" : "destructive"
                                    }
                                    className="w-16 justify-center"
                                  >
                                    {r.status}
                                  </Badge>
                                  <span className="text-muted-foreground">
                                    {relTime(r.startedAt)}
                                  </span>
                                  {r.httpStatus ? <span>HTTP {r.httpStatus}</span> : null}
                                  <span className="truncate max-w-md">
                                    {r.summary || ""}
                                  </span>
                                  <span className="text-muted-foreground">
                                    {r.triggeredBy || ""}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
